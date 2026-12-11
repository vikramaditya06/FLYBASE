import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import http from 'node:http';
import { Server as SocketServer } from 'socket.io';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, isoNow, parseJson } from './db.js';
import { canSeeMessage as messageVisible, publicParticipant } from './access.js';
import { randomToken, hashToken, validCoordinates, finiteNumber, haversineMeters, timingSafeStringEqual } from './domain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const origins = (process.env.CORS_ORIGINS || process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(x => x.trim());
const io = new SocketServer(server, {
  cors: { origin: origins, methods: ['GET', 'POST'], credentials: false },
  maxHttpBufferSize: 2 * 1024 * 1024,
});
const PORT = Number(process.env.PORT || 3001);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
app.use((_req, res, next) => { res.setHeader('Referrer-Policy', 'no-referrer'); next(); });
app.use(cors({ origin: origins, credentials: false }));
app.use(express.json({ limit: '2mb' }));
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.use('/api', rateLimit({ windowMs: 60_000, limit: Number(process.env.API_RATE_LIMIT || 2400), standardHeaders: 'draft-7', legacyHeaders: false }));

const cleanText = (v, max = 160) => String(v ?? '').trim().slice(0, max);
const isFiniteNumber = finiteNumber;
const RESPONDER_ROLES = new Set(['Drone operator', 'Fire command', 'Police', 'Paramedic', 'Site security', 'Utility / Hazmat', 'Management', 'Volunteer', 'Field participant', 'Other']);
const incidentRoom = id => `incident:${id}`;
const participantRoom = id => `participant:${id}`;

function addEvent(incidentId, eventType, actorId, payload = {}, { broadcast = true } = {}) {
  const occurredAt = isoNow();
  const result = db.prepare(`INSERT INTO events (incident_id, event_type, actor_id, occurred_at, payload_json)
    VALUES (?, ?, ?, ?, ?)`).run(incidentId, eventType, actorId || null, occurredAt, JSON.stringify(payload));
  const event = { id: Number(result.lastInsertRowid), incidentId, type: eventType, actorId: actorId || null, occurredAt, payload };
  if (broadcast) io.to(incidentRoom(incidentId)).emit('incident:event', event);
  return event;
}

// Sockets do not survive a server restart. Reconcile persisted presence before
// accepting traffic so a restarted service never reports phantom online users.
const previouslyConnected = db.prepare(`SELECT p.id, p.incident_id, p.name
  FROM participants p JOIN incidents i ON i.id = p.incident_id
  WHERE p.connected = 1 AND p.left_at IS NULL AND i.status = 'active'`).all();
db.prepare(`UPDATE participants SET connected = 0 WHERE connected = 1
  AND left_at IS NULL AND incident_id IN (SELECT id FROM incidents WHERE status = 'active')`).run();
for (const participant of previouslyConnected) {
  addEvent(participant.incident_id, 'participant.disconnected', participant.id,
    { name: participant.name, reason: 'server_restart' }, { broadcast: false });
}

function participantRow(id) {
  return db.prepare('SELECT * FROM participants WHERE id = ?').get(id);
}

function resolveSession(token) {
  if (!token || typeof token !== 'string' || token.length < 20) return null;
  const tokenHash = hashToken(token);
  const owner = db.prepare('SELECT * FROM incidents WHERE owner_token_hash = ?').get(tokenHash);
  if (owner) return { incident: owner, role: 'owner', actorId: db.prepare("SELECT id FROM participants WHERE incident_id = ? AND role = 'Incident owner'").get(owner.id)?.id, sessionKind: 'owner' };
  const reviewer = db.prepare('SELECT * FROM incidents WHERE reviewer_token_hash = ? AND reviewer_token_hash IS NOT NULL').get(tokenHash);
  if (reviewer) return { incident: reviewer, role: 'reviewer', actorId: null, sessionKind: 'reviewer' };
  const participant = db.prepare('SELECT * FROM participants WHERE session_token_hash = ? AND session_token_hash IS NOT NULL').get(tokenHash);
  if (participant) {
    const incident = db.prepare('SELECT * FROM incidents WHERE id = ?').get(participant.incident_id);
    if (!incident || incident.status !== 'active' || participant.left_at) return null;
    return { incident, role: 'participant', actorId: participant.id, participant, sessionKind: 'participant' };
  }
  return null;
}

function sessionFromRequest(req) {
  const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null;
  return req.headers['x-session-token'] || bearer || req.body?.sessionToken || null;
}

function requireSession(req, res, next) {
  const session = resolveSession(sessionFromRequest(req));
  if (!session) return res.status(401).json({ error: 'This incident link is invalid, expired, or no longer active.' });
  const expectedId = req.params.incidentId || req.params.id;
  if (expectedId && expectedId !== session.incident.id) return res.status(403).json({ error: 'This access link belongs to a different incident.' });
  req.session = session;
  if (session.incident.status === 'closed' && session.role === 'participant') {
    return res.status(410).json({ error: 'This incident is closed. Live participant access has ended.' });
  }
  next();
}

function requireMutable(req, res, next) {
  if (req.session?.role === 'reviewer') return res.status(403).json({ error: 'Reviewer access is read-only.' });
  if (req.session?.incident?.status !== 'active') return res.status(410).json({ error: 'This incident is closed and cannot be changed.' });
  next();
}

function requireOwner(req, res, next) {
  if (req.session?.role !== 'owner') return res.status(403).json({ error: 'Only the incident owner can perform this action.' });
  next();
}

function buildSnapshot(session) {
  const incident = session.incident;
  const participants = db.prepare(`SELECT id, name, organization, role, joined_at AS joinedAt, left_at AS leftAt,
    connected, last_seen_at AS lastSeenAt, latitude, longitude, location_accuracy AS locationAccuracy,
    location_updated_at AS locationUpdatedAt FROM participants WHERE incident_id = ? ORDER BY joined_at`).all(incident.id).map(p => {
      const points = db.prepare(`SELECT occurred_at, payload_json FROM events WHERE incident_id = ? AND actor_id = ? AND event_type = 'participant.location_updated' ORDER BY id DESC LIMIT 30`).all(incident.id, p.id).reverse();
      let stationary = false;
      if (points.length >= 3) {
        const parsed = points.map(x => ({ time: new Date(x.occurred_at).getTime(), ...parseJson(x.payload_json, {}) }));
        const duration = parsed.at(-1).time - parsed[0].time;
        if (duration >= 10 * 60 * 1000) {
          const origin = parsed[0];
          stationary = parsed.every(point => validCoordinates(point.latitude, point.longitude) && haversineMeters(origin, point) <= 5);
        }
      }
      return { ...p, stationary };
    });
  const drones = db.prepare(`SELECT id, name, state, latitude, longitude, heading, battery,
    telemetry_json, warnings_json, feed_status AS feedStatus, feed_url AS feedUrl, updated_at AS updatedAt FROM drones WHERE incident_id = ?`).all(incident.id)
    .map(d => ({ ...d, telemetry: parseJson(d.telemetry_json, {}), warnings: parseJson(d.warnings_json, []) }));
  const annotations = db.prepare(`SELECT id, creator_id AS creatorId, kind, label, description, latitude, longitude,
    radius_m AS radiusM, status, created_at AS createdAt, updated_at AS updatedAt
    FROM annotations WHERE incident_id = ? ORDER BY created_at`).all(incident.id);
  const rawMessages = db.prepare(`SELECT * FROM messages WHERE incident_id = ? ORDER BY created_at`).all(incident.id);
  const messages = rawMessages.filter(m => messageVisible(m, session)).map(m => ({
    id: m.id, senderId: m.sender_id, recipientType: m.recipient_type, recipientId: m.recipient_id,
    recipientRole: m.recipient_role, priority: m.priority, kind: m.kind, body: m.body,
    latitude: m.latitude, longitude: m.longitude, attachmentId: m.attachment_id,
    createdAt: m.created_at, acknowledgements: parseJson(m.ack_json, []),
  }));
  const events = db.prepare(`SELECT id, event_type AS type, actor_id AS actorId, occurred_at AS occurredAt, payload_json
    FROM events WHERE incident_id = ? ORDER BY id`).all(incident.id).map(e => ({
      id: e.id, type: e.type, actorId: e.actorId, occurredAt: e.occurredAt, payload: parseJson(e.payload_json, {}),
    })).filter(event => {
      if (!['message.sent', 'observation.shared', 'drone_request.shared', 'message.acknowledged'].includes(event.type)) return true;
      const message = event.payload?.messageId ? db.prepare('SELECT * FROM messages WHERE id = ? AND incident_id = ?').get(event.payload.messageId, incident.id) : null;
      return !!message && messageVisible(message, session);
    });
  const actor = session.actorId ? participants.find(p => p.id === session.actorId) : null;
  return {
    incident: {
      id: incident.id, name: incident.name, incidentType: incident.incident_type, siteName: incident.site_name,
      siteAddress: incident.site_address, latitude: incident.latitude, longitude: incident.longitude,
      status: incident.status, createdAt: incident.created_at, closedAt: incident.closed_at,
    },
    access: { role: session.role, actorId: session.actorId, actorName: actor?.name || (session.role === 'owner' ? 'Incident owner' : 'Reviewer') },
    participants, drones, annotations, messages, events,
  };
}

function messageAudienceIds(row) {
  const ownerId = db.prepare("SELECT id FROM participants WHERE incident_id = ? AND role = 'Incident owner'").get(row.incident_id)?.id;
  let ids;
  if (row.recipient_type === 'person') ids = [row.sender_id, row.recipient_id];
  else if (row.recipient_type === 'team') ids = db.prepare('SELECT id FROM participants WHERE incident_id = ? AND role = ? AND left_at IS NULL').all(row.incident_id, row.recipient_role).map(p => p.id).concat(row.sender_id);
  else ids = db.prepare('SELECT id FROM participants WHERE incident_id = ? AND left_at IS NULL').all(row.incident_id).map(p => p.id);
  if (ownerId) ids.push(ownerId);
  return [...new Set(ids.filter(Boolean))];
}

function emitPrivateMessageEvent(row, event) {
  for (const id of messageAudienceIds(row)) io.to(participantRoom(id)).emit('incident:event', event);
}

function broadcastMessage(row) {
  const message = {
    id: row.id, senderId: row.sender_id, recipientType: row.recipient_type, recipientId: row.recipient_id,
    recipientRole: row.recipient_role, priority: row.priority, kind: row.kind, body: row.body,
    latitude: row.latitude, longitude: row.longitude, attachmentId: row.attachment_id,
    createdAt: row.created_at, acknowledgements: [],
  };
  if (row.recipient_type === 'all') io.to(incidentRoom(row.incident_id)).emit('message:new', message);
  else for (const id of messageAudienceIds(row)) io.to(participantRoom(id)).emit('message:new', message);
}

function insertMessage({ incidentId, senderId, recipientType = 'all', recipientId = null, recipientRole = null,
  priority = 'normal', kind = 'message', body, latitude = null, longitude = null, attachmentId = null, beforeInsert = null }) {
  const id = crypto.randomUUID();
  const createdAt = isoNow();
  const createMessageTx = db.transaction(() => {
    if (beforeInsert) beforeInsert();
    db.prepare(`INSERT INTO messages (id, incident_id, sender_id, recipient_type, recipient_id, recipient_role,
      priority, kind, body, latitude, longitude, attachment_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, incidentId, senderId, recipientType, recipientId, recipientRole, priority, kind, body, latitude, longitude, attachmentId, createdAt);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    const event = addEvent(incidentId, kind === 'message' ? 'message.sent' : `${kind}.shared`, senderId, {
      messageId: id, preview: body.slice(0, 180), recipientType, recipientId, recipientRole, priority, latitude, longitude, attachmentId,
    }, { broadcast: false });
    return { row, event };
  });
  const { row, event } = createMessageTx();
  if (recipientType === 'all') io.to(incidentRoom(incidentId)).emit('incident:event', event);
  else emitPrivateMessageEvent(row, event);
  broadcastMessage(row);
  return row;
}

// Create an incident and its two simulated aircraft. Tokens are only returned once; the database stores hashes.
app.post('/api/incidents', (req, res) => {
  const name = cleanText(req.body?.name, 100);
  const siteName = cleanText(req.body?.siteName, 100);
  const incidentType = cleanText(req.body?.incidentType || 'Fire', 40);
  const siteAddress = cleanText(req.body?.siteAddress, 180);
  const ownerName = cleanText(req.body?.ownerName || 'Incident owner', 80);
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  if (!name || !siteName || !validCoordinates(req.body?.latitude, req.body?.longitude)) {
    return res.status(400).json({ error: 'Provide an incident name, site name and valid map coordinates.' });
  }
  const id = crypto.randomUUID();
  const ownerToken = randomToken();
  const inviteToken = randomToken();
  const createdAt = isoNow();
  const ownerId = crypto.randomUUID();
  const tx = db.transaction(() => {
    db.prepare(`INSERT INTO incidents (id, name, incident_type, site_name, site_address, latitude, longitude,
      created_at, owner_token_hash, invite_token_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, name, incidentType, siteName, siteAddress, latitude, longitude, createdAt, hashToken(ownerToken), hashToken(inviteToken));
    db.prepare(`INSERT INTO participants (id, incident_id, name, organization, role, joined_at, connected, last_seen_at)
      VALUES (?, ?, ?, ?, 'Incident owner', ?, 0, ?)`)
      .run(ownerId, id, ownerName, siteName, createdAt, createdAt);
    const drone1 = crypto.randomUUID();
    const drone2 = crypto.randomUUID();
    const t1 = { altitude_m: 62, ground_speed_mps: 6.2, heading_deg: 35, battery_pct: 94, gps_satellites: 17, wind_mps: 3.1, camera_mode: 'RGB', link_quality_pct: 98 };
    const t2 = { altitude_m: 48, ground_speed_mps: 4.8, heading_deg: 215, battery_pct: 87, gps_satellites: 16, wind_mps: 3.1, camera_mode: 'THERMAL', thermal_hotspot_c: 71.4, link_quality_pct: 95 };
    db.prepare(`INSERT INTO drones (id, incident_id, name, state, latitude, longitude, heading, battery, telemetry_json, warnings_json, updated_at)
      VALUES (?, ?, ?, 'AIRBORNE', ?, ?, 35, 94, ?, '[]', ?)`)
      .run(drone1, id, 'FB-DRONE-01', Math.max(-90, Math.min(90, latitude + 0.0008)), Math.max(-180, Math.min(180, longitude + 0.0009)), JSON.stringify(t1), createdAt);
    db.prepare(`INSERT INTO drones (id, incident_id, name, state, latitude, longitude, heading, battery, telemetry_json, warnings_json, updated_at)
      VALUES (?, ?, ?, 'AIRBORNE', ?, ?, 215, 87, ?, '[]', ?)`)
      .run(drone2, id, 'FB-DRONE-02', Math.max(-90, Math.min(90, latitude - 0.0007)), Math.max(-180, Math.min(180, longitude - 0.0008)), JSON.stringify(t2), createdAt);
    addEvent(id, 'incident.created', ownerId, { name, siteName, incidentType });
    addEvent(id, 'participant.joined', ownerId, { name: 'Incident owner', role: 'Incident owner', organization: siteName });
    addEvent(id, 'simulator.connected', ownerId, { droneCount: 2, message: 'Local simulator started.' });
  });
  tx();
  res.status(201).json({ incidentId: id, ownerToken, inviteToken, incidentUrl: `/incident/${id}`, inviteUrl: `/join/${inviteToken}` });
});

// Bearer invite links are intentionally incident-scoped and do not create permanent user accounts.
app.post('/api/join/:inviteToken', (req, res) => {
  const inviteHash = hashToken(req.params.inviteToken);
  const incident = db.prepare('SELECT * FROM incidents WHERE invite_token_hash = ?').get(inviteHash);
  if (!incident || incident.status !== 'active') return res.status(410).json({ error: 'This invitation is invalid or the incident has ended.' });
  const name = cleanText(req.body?.name, 80);
  const organization = cleanText(req.body?.organization, 100);
  const role = cleanText(req.body?.role || 'Field participant', 60);
  if (!name) return res.status(400).json({ error: 'Enter your name to join.' });
  if (!RESPONDER_ROLES.has(role)) return res.status(400).json({ error: 'Choose a valid response role.' });
  const id = crypto.randomUUID();
  const sessionToken = randomToken();
  const joinedAt = isoNow();
  const joinTx = db.transaction(() => {
    db.prepare(`INSERT INTO participants (id, incident_id, name, organization, role, session_token_hash, joined_at, connected, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`)
      .run(id, incident.id, name, organization, role, hashToken(sessionToken), joinedAt, joinedAt);
    return addEvent(incident.id, 'participant.joined', id, { name, role, organization: organization || 'Independent' }, { broadcast: false });
  });
  const joinedEvent = joinTx();
  io.to(incidentRoom(incident.id)).emit('incident:event', joinedEvent);
  // Never broadcast the database row: it contains the hashed session credential.
  io.to(incidentRoom(incident.id)).emit('participant:updated', publicParticipant(participantRow(id)));
  res.status(201).json({ incidentId: incident.id, participantId: id, sessionToken, incidentUrl: `/incident/${incident.id}` });
});

// A separate, read-only reviewer link is issued only after closure.
app.post('/api/review/:reviewToken', (req, res) => {
  const incident = db.prepare('SELECT * FROM incidents WHERE reviewer_token_hash = ?').get(hashToken(req.params.reviewToken));
  if (!incident || incident.status !== 'closed') return res.status(404).json({ error: 'Review link not found.' });
  res.json({ incidentId: incident.id, sessionToken: req.params.reviewToken, incidentUrl: `/incident/${incident.id}` });
});

app.post('/api/incidents/:id/invite', requireSession, requireMutable, requireOwner, (req, res) => {
  const inviteToken = randomToken();
  const event = db.transaction(() => {
    db.prepare('UPDATE incidents SET invite_token_hash = ? WHERE id = ?').run(hashToken(inviteToken), req.session.incident.id);
    return addEvent(req.session.incident.id, 'invitation.rotated', req.session.actorId,
      { message: 'A new incident invitation link was generated.' }, { broadcast: false });
  })();
  io.to(incidentRoom(req.session.incident.id)).emit('incident:event', event);
  res.json({ inviteToken, inviteUrl: `/join/${inviteToken}` });
});

app.post('/api/incidents/:id/incident-location', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  if (!validCoordinates(req.body?.latitude, req.body?.longitude)) {
    return res.status(400).json({ error: 'Invalid incident coordinates.' });
  }
  const updatedAt = isoNow();
  const event = db.transaction(() => {
    db.prepare('UPDATE incidents SET latitude = ?, longitude = ? WHERE id = ?').run(latitude, longitude, req.session.incident.id);
    return addEvent(req.session.incident.id, 'incident.location_updated', req.session.actorId,
      { latitude, longitude }, { broadcast: false });
  })();
  io.to(incidentRoom(req.session.incident.id)).emit('incident:event', event);
  io.to(incidentRoom(req.session.incident.id)).emit('incident:location', { latitude, longitude, updatedAt });
  res.json({ ok: true, latitude, longitude, updatedAt });
});

app.get('/api/incidents/:id', requireSession, (req, res) => res.json(buildSnapshot(req.session)));

app.post('/api/incidents/:id/heartbeat', requireSession, requireMutable, (req, res) => {
  if (req.session.actorId) db.prepare('UPDATE participants SET last_seen_at = ? WHERE id = ?').run(isoNow(), req.session.actorId);
  res.json({ ok: true, serverTime: isoNow() });
});

app.post('/api/incidents/:id/location', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer cannot share a live location.' });
  const lat = Number(req.body?.latitude);
  const lng = Number(req.body?.longitude);
  if (!validCoordinates(req.body?.latitude, req.body?.longitude)) return res.status(400).json({ error: 'Invalid coordinates.' });
  const accuracy = req.body?.accuracy === undefined || req.body?.accuracy === null ? null : Number(req.body.accuracy);
  if (accuracy !== null && (!isFiniteNumber(req.body.accuracy) || accuracy < 0 || accuracy > 10_000)) return res.status(400).json({ error: 'Location accuracy must be between 0 and 10000 metres.' });
  const now = isoNow();
  const locationEvent = db.transaction(() => {
    // Read the audit throttle inside the same write transaction. Concurrent
    // tabs therefore cannot both decide to emit the same 25-second checkpoint.
    const existing = db.prepare('SELECT last_location_event_at FROM participants WHERE id = ?').get(req.session.actorId);
    const lastEvent = existing?.last_location_event_at ? new Date(existing.last_location_event_at).getTime() : 0;
    const shouldAudit = Date.now() - lastEvent > 25_000;
    db.prepare(`UPDATE participants SET latitude = ?, longitude = ?, location_accuracy = ?, location_updated_at = ?, last_seen_at = ? WHERE id = ?`)
      .run(lat, lng, accuracy, now, now, req.session.actorId);
    if (!shouldAudit) return null;
    db.prepare('UPDATE participants SET last_location_event_at = ? WHERE id = ?').run(now, req.session.actorId);
    return addEvent(req.session.incident.id, 'participant.location_updated', req.session.actorId,
      { latitude: lat, longitude: lng, accuracy }, { broadcast: false });
  })();
  io.to(incidentRoom(req.session.incident.id)).emit('participant:location', {
    id: req.session.actorId, latitude: lat, longitude: lng, locationAccuracy: accuracy, locationUpdatedAt: now,
  });
  if (locationEvent) io.to(incidentRoom(req.session.incident.id)).emit('incident:event', locationEvent);
  res.json({ ok: true, updatedAt: now });
});

app.post('/api/incidents/:id/messages', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const body = cleanText(req.body?.body, 1200);
  const recipientType = req.body?.recipientType || 'all';
  const priority = req.body?.priority === 'urgent' ? 'urgent' : 'normal';
  let recipientId = null;
  let recipientRole = null;
  if (!body) return res.status(400).json({ error: 'Message cannot be empty.' });
  if (!['all', 'person', 'team'].includes(recipientType)) return res.status(400).json({ error: 'Invalid recipient.' });
  if (recipientType === 'person') {
    recipientId = cleanText(req.body?.recipientId, 80);
    const found = db.prepare('SELECT id FROM participants WHERE id = ? AND incident_id = ? AND left_at IS NULL').get(recipientId, req.session.incident.id);
    if (!found) return res.status(400).json({ error: 'Recipient is not an active incident participant.' });
  }
  if (recipientType === 'team') {
    recipientRole = cleanText(req.body?.recipientRole, 60);
    if (!RESPONDER_ROLES.has(recipientRole)) return res.status(400).json({ error: 'Choose a valid incident team.' });
  }
  const row = insertMessage({ incidentId: req.session.incident.id, senderId: req.session.actorId, body, recipientType, recipientId, recipientRole, priority });
  res.status(201).json({ id: row.id, createdAt: row.created_at });
});

app.post('/api/incidents/:id/messages/:messageId/ack', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const ackResult = db.transaction(() => {
    const row = db.prepare('SELECT * FROM messages WHERE id = ? AND incident_id = ?').get(req.params.messageId, req.session.incident.id);
    if (!row || !messageVisible(row, req.session)) return { missing: true };
    if (row.sender_id === req.session.actorId) return { row, sender: true, list: parseJson(row.ack_json, []) };
    const list = parseJson(row.ack_json, []);
    if (list.includes(req.session.actorId)) return { row, list, duplicate: true };
    list.push(req.session.actorId);
    db.prepare('UPDATE messages SET ack_json = ? WHERE id = ?').run(JSON.stringify(list), row.id);
    const event = addEvent(req.session.incident.id, 'message.acknowledged', req.session.actorId,
      { messageId: row.id, acknowledgementCount: list.length }, { broadcast: false });
    return { row, list, event };
  })();
  if (ackResult.missing) return res.status(404).json({ error: 'Message not found.' });
  if (ackResult.sender || ackResult.duplicate) return res.json({ ok: true, count: ackResult.list.length });
  const ackUpdate = { messageId: ackResult.row.id, participantId: req.session.actorId, count: ackResult.list.length };
  if (ackResult.row.recipient_type === 'all') io.to(incidentRoom(req.session.incident.id)).emit('message:acknowledged', ackUpdate);
  else for (const id of messageAudienceIds(ackResult.row)) io.to(participantRoom(id)).emit('message:acknowledged', ackUpdate);
  if (ackResult.row.recipient_type === 'all') io.to(incidentRoom(req.session.incident.id)).emit('incident:event', ackResult.event);
  else emitPrivateMessageEvent(ackResult.row, ackResult.event);
  res.json({ ok: true, count: ackResult.list.length });
});

app.post('/api/incidents/:id/observations', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const body = cleanText(req.body?.body, 1200);
  if (!body) return res.status(400).json({ error: 'Add a short observation before sharing.' });
  const hasLatitude = req.body?.latitude !== undefined && req.body?.latitude !== null && req.body?.latitude !== '';
  const hasLongitude = req.body?.longitude !== undefined && req.body?.longitude !== null && req.body?.longitude !== '';
  if (hasLatitude !== hasLongitude || (hasLatitude && !validCoordinates(req.body.latitude, req.body.longitude))) {
    return res.status(400).json({ error: 'Provide both valid observation coordinates or leave the location blank.' });
  }
  const lat = hasLatitude ? Number(req.body.latitude) : null;
  const lng = hasLongitude ? Number(req.body.longitude) : null;
  let attachmentId = null;
  if (req.body?.imageDataUrl) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(req.body.imageDataUrl);
    if (!match) return res.status(400).json({ error: 'Only JPEG, PNG and WebP images are supported.' });
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 1_000_000) return res.status(413).json({ error: 'Image must be 1 MB or smaller for field-network use.' });
    const isJpeg = match[1] === 'image/jpeg' && buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = match[1] === 'image/png' && buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isWebp = match[1] === 'image/webp' && buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) return res.status(400).json({ error: 'The uploaded file does not match its declared JPEG, PNG or WebP format.' });
    attachmentId = crypto.randomUUID();
    const imageType = match[1];
    const createAttachment = () => db.prepare('INSERT INTO attachments (id, incident_id, content_type, data, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(attachmentId, req.session.incident.id, imageType, buffer, isoNow());
    const row = insertMessage({ incidentId: req.session.incident.id, senderId: req.session.actorId, body, kind: 'observation', latitude: lat, longitude: lng, attachmentId, beforeInsert: createAttachment });
    return res.status(201).json({ id: row.id, attachmentId });
  }
  const row = insertMessage({ incidentId: req.session.incident.id, senderId: req.session.actorId, body, kind: 'observation', latitude: lat, longitude: lng });
  res.status(201).json({ id: row.id, attachmentId });
});

app.get('/api/incidents/:id/attachments/:attachmentId', requireSession, (req, res) => {
  const row = db.prepare('SELECT * FROM attachments WHERE id = ? AND incident_id = ?').get(req.params.attachmentId, req.session.incident.id);
  if (!row) return res.status(404).end();
  res.setHeader('Content-Type', row.content_type);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(row.data);
});

app.post('/api/incidents/:id/annotations', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const kind = cleanText(req.body?.kind, 30);
  const label = cleanText(req.body?.label, 100);
  const description = cleanText(req.body?.description, 300);
  const rawRadius = req.body?.radiusM ?? 0;
  const radius = Number(rawRadius);
  const kinds = new Set(['hazard', 'no-go', 'staging', 'search', 'point', 'safe-zone']);
  if (!kinds.has(kind) || !label || !validCoordinates(req.body?.latitude, req.body?.longitude)
      || !isFiniteNumber(rawRadius) || radius < 0 || radius > 2000) {
    return res.status(400).json({ error: 'Provide a valid annotation type, label, coordinates and radius (0–2000 m).' });
  }
  const id = crypto.randomUUID();
  const createdAt = isoNow();
  const result = db.transaction(() => {
    db.prepare(`INSERT INTO annotations (id, incident_id, creator_id, kind, label, description, latitude, longitude, radius_m, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, req.session.incident.id, req.session.actorId, kind, label, description, Number(req.body.latitude), Number(req.body.longitude), radius, createdAt, createdAt);
    const annotation = db.prepare('SELECT id, creator_id AS creatorId, kind, label, description, latitude, longitude, radius_m AS radiusM, status, created_at AS createdAt, updated_at AS updatedAt FROM annotations WHERE id = ?').get(id);
    const event = addEvent(req.session.incident.id, 'annotation.created', req.session.actorId, annotation, { broadcast: false });
    return { annotation, event };
  })();
  io.to(incidentRoom(req.session.incident.id)).emit('incident:event', result.event);
  io.to(incidentRoom(req.session.incident.id)).emit('annotation:updated', result.annotation);
  res.status(201).json(result.annotation);
});

app.post('/api/incidents/:id/annotations/:annotationId/retire', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const annotation = db.prepare('SELECT * FROM annotations WHERE id = ? AND incident_id = ?').get(req.params.annotationId, req.session.incident.id);
  if (!annotation) return res.status(404).json({ error: 'Annotation not found.' });
  const updatedAt = isoNow();
  const event = db.transaction(() => {
    db.prepare("UPDATE annotations SET status = 'retired', updated_at = ? WHERE id = ?").run(updatedAt, annotation.id);
    return addEvent(req.session.incident.id, 'annotation.retired', req.session.actorId,
      { annotationId: annotation.id, label: annotation.label }, { broadcast: false });
  })();
  io.to(incidentRoom(req.session.incident.id)).emit('incident:event', event);
  io.to(incidentRoom(req.session.incident.id)).emit('annotation:retired', { id: annotation.id, updatedAt });
  res.json({ ok: true });
});

app.post('/api/incidents/:id/drone-requests', requireSession, requireMutable, (req, res) => {
  if (!req.session.actorId) return res.status(403).json({ error: 'Reviewer access is read-only.' });
  const body = cleanText(req.body?.body, 500);
  const droneId = cleanText(req.body?.droneId, 80) || null;
  if (!body) return res.status(400).json({ error: 'Describe what the drone team should inspect.' });
  const hasLatitude = req.body?.latitude !== undefined && req.body?.latitude !== null && req.body?.latitude !== '';
  const hasLongitude = req.body?.longitude !== undefined && req.body?.longitude !== null && req.body?.longitude !== '';
  if (!hasLatitude || !hasLongitude || !validCoordinates(req.body?.latitude, req.body?.longitude)) {
    return res.status(400).json({ error: 'A drone observation request needs both valid target coordinates.' });
  }
  const selectedDrone = droneId ? db.prepare('SELECT id, name FROM drones WHERE id = ? AND incident_id = ?').get(droneId, req.session.incident.id) : null;
  if (droneId && !selectedDrone) return res.status(400).json({ error: 'Selected drone does not belong to this incident.' });
  const lat = Number(req.body.latitude);
  const lng = Number(req.body.longitude);
  const messageBody = selectedDrone ? `${body} (Preferred aircraft: ${selectedDrone.name})` : body;
  const row = insertMessage({ incidentId: req.session.incident.id, senderId: req.session.actorId, body: messageBody, kind: 'drone_request', latitude: lat, longitude: lng });
  addEvent(req.session.incident.id, 'drone.requested', req.session.actorId, {
    messageId: row.id, droneId, droneName: selectedDrone?.name || null, latitude: lat, longitude: lng, request: body,
  });
  res.status(201).json({ id: row.id });
});

app.post('/api/incidents/:id/participants/leave', requireSession, requireMutable, async (req, res) => {
  if (req.session.role !== 'participant') return res.status(400).json({ error: 'The incident owner cannot leave; close the incident instead.' });
  const at = isoNow();
  const event = db.transaction(() => {
    db.prepare('UPDATE participants SET left_at = ?, session_token_hash = NULL, connected = 0 WHERE id = ?').run(at, req.session.actorId);
    return addEvent(req.session.incident.id, 'participant.left', req.session.actorId,
      { name: req.session.participant.name, role: req.session.participant.role }, { broadcast: false });
  })();
  io.to(incidentRoom(req.session.incident.id)).emit('incident:event', event);
  io.to(incidentRoom(req.session.incident.id)).emit('participant:removed', { id: req.session.actorId, leftAt: at });
  for (const socket of await io.in(participantRoom(req.session.actorId)).fetchSockets()) socket.disconnect(true);
  res.json({ ok: true });
});

app.post('/api/incidents/:id/close', requireSession, requireMutable, requireOwner, async (req, res) => {
  const reviewerToken = randomToken();
  const closedAt = isoNow();
  const closeTx = db.transaction(() => {
    db.prepare(`UPDATE incidents SET status = 'closed', closed_at = ?, reviewer_token_hash = ? WHERE id = ?`)
      .run(closedAt, hashToken(reviewerToken), req.session.incident.id);
    db.prepare(`UPDATE participants SET connected = 0,
      session_token_hash = CASE WHEN role = 'Incident owner' THEN session_token_hash ELSE NULL END
      WHERE incident_id = ?`).run(req.session.incident.id);
    return addEvent(req.session.incident.id, 'incident.closed', req.session.actorId,
      { closedAt, note: cleanText(req.body?.note, 300) }, { broadcast: false });
  });
  const closedEvent = closeTx();
  io.to(incidentRoom(req.session.incident.id)).emit('incident:event', closedEvent);
  io.to(incidentRoom(req.session.incident.id)).emit('incident:closed', { closedAt });
  for (const socket of await io.in(incidentRoom(req.session.incident.id)).fetchSockets()) {
    if (socket.data.session?.role !== 'owner') socket.disconnect(true);
  }
  res.json({ ok: true, closedAt, reviewerUrl: `/review/${reviewerToken}` });
});

app.get('/api/incidents/:id/export', requireSession, (req, res) => {
  if (req.session.incident.status !== 'closed') return res.status(409).json({ error: 'The incident record can be exported after closure.' });
  if (!['owner', 'reviewer'].includes(req.session.role)) return res.status(403).json({ error: 'Only the owner or an authorized reviewer can export the closed record.' });
  const snapshot = buildSnapshot(req.session);
  const exportData = {
    exportedAt: isoNow(),
    incident: snapshot.incident,
    participants: snapshot.participants,
    drones: snapshot.drones,
    annotations: snapshot.annotations,
    messages: snapshot.messages,
    events: snapshot.events,
    note: 'Closed incident history is read-only. Timestamps are stored in UTC (ISO 8601).',
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="incident-${req.params.id}.json"`);
  res.send(JSON.stringify(exportData, null, 2));
});

// External simulator adapter. Keep the schema open: arbitrary telemetry keys are persisted and surfaced.
app.post('/api/simulator/ingest', (req, res) => {
  const expected = process.env.SIMULATOR_API_KEY;
  const supplied = req.headers['x-simulator-key'];
  if (typeof expected !== 'string' || expected.length < 32
    || expected === 'replace-with-a-long-random-secret'
    || !timingSafeStringEqual(expected, supplied)) {
    return res.status(401).json({ error: 'Simulator authentication failed. Configure a 32-character-or-longer SIMULATOR_API_KEY.' });
  }
  const incidentId = cleanText(req.body?.incidentId, 80);
  const droneId = cleanText(req.body?.droneId, 80);
  const incident = db.prepare("SELECT * FROM incidents WHERE id = ? AND status = 'active'").get(incidentId);
  const drone = db.prepare('SELECT * FROM drones WHERE id = ? AND incident_id = ?').get(droneId, incidentId);
  if (!incident || !drone) return res.status(404).json({ error: 'Active incident or drone not found.' });

  const hasLat = Object.hasOwn(req.body || {}, 'latitude');
  const hasLng = Object.hasOwn(req.body || {}, 'longitude');
  const lat = hasLat ? req.body.latitude : drone.latitude;
  const lng = hasLng ? req.body.longitude : drone.longitude;
  if ((hasLat || hasLng) && !validCoordinates(lat, lng)) return res.status(400).json({ error: 'Invalid drone coordinates.' });

  const hasHeading = Object.hasOwn(req.body || {}, 'heading');
  const hasBattery = Object.hasOwn(req.body || {}, 'battery');
  const heading = hasHeading ? Number(req.body.heading) : drone.heading;
  const battery = hasBattery ? Number(req.body.battery) : drone.battery;
  if ((hasHeading && !isFiniteNumber(req.body.heading)) || !isFiniteNumber(heading) || heading < 0 || heading > 360) return res.status(400).json({ error: 'Heading must be a finite value between 0 and 360 degrees.' });
  if ((hasBattery && !isFiniteNumber(req.body.battery)) || !isFiniteNumber(battery) || battery < 0 || battery > 100) return res.status(400).json({ error: 'Battery must be a finite percentage between 0 and 100.' });

  let telemetry = parseJson(drone.telemetry_json, {});
  if (Object.hasOwn(req.body || {}, 'telemetry')) {
    const incoming = req.body.telemetry;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return res.status(400).json({ error: 'Telemetry must be a JSON object.' });
    telemetry = incoming;
  }
  let warnings = parseJson(drone.warnings_json, []);
  if (Object.hasOwn(req.body || {}, 'warnings')) {
    if (!Array.isArray(req.body.warnings) || req.body.warnings.some(w => typeof w !== 'string')) return res.status(400).json({ error: 'Warnings must be an array of strings.' });
    warnings = req.body.warnings.slice(0, 20).map(w => cleanText(w, 180)).filter(Boolean);
  }
  if (Object.hasOwn(req.body || {}, 'state') && typeof req.body.state !== 'string') {
    return res.status(400).json({ error: 'Drone state must be a string.' });
  }
  if (Buffer.byteLength(JSON.stringify(telemetry), 'utf8') > 256_000) {
    return res.status(413).json({ error: 'Telemetry payload is limited to 256 KB.' });
  }

  let feedUrl = drone.feed_url;
  if (Object.hasOwn(req.body || {}, 'feedUrl')) {
    if (req.body.feedUrl === null || req.body.feedUrl === '') feedUrl = null;
    else {
      if (typeof req.body.feedUrl !== 'string' || req.body.feedUrl.length > 1000) return res.status(400).json({ error: 'Video URL must be a valid HTTP(S) URL up to 1000 characters.' });
      try {
        const parsed = new URL(req.body.feedUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Unsupported protocol');
        feedUrl = parsed.toString();
      } catch { return res.status(400).json({ error: 'Video URL must be a valid HTTP(S) URL.' }); }
    }
  }

  const state = cleanText(req.body?.state || drone.state, 40) || drone.state;
  const updatedAt = isoNow();
  const updateResult = db.transaction(() => {
    // Audit row and current drone state commit together, so a state update cannot
    // silently succeed while its required history record is lost.
    const recent = db.prepare(`SELECT occurred_at, payload_json FROM events
      WHERE incident_id = ? AND event_type = 'simulator.telemetry' ORDER BY id DESC LIMIT 100`).all(incidentId);
    const previous = recent.find(event => parseJson(event.payload_json, {}).droneId === droneId);
    const previousPayload = previous ? parseJson(previous.payload_json, {}) : {};
    const elapsedMs = previous ? Date.now() - new Date(previous.occurred_at).getTime() : Infinity;
    const importantChange = previous && (previousPayload.state !== state || JSON.stringify(previousPayload.warnings || []) !== JSON.stringify(warnings));
    db.prepare(`UPDATE drones SET state = ?, latitude = ?, longitude = ?, heading = ?, battery = ?, telemetry_json = ?, warnings_json = ?, feed_status = 'external', feed_url = ?, updated_at = ? WHERE id = ?`)
      .run(state, Number(lat), Number(lng), heading, battery, JSON.stringify(telemetry), JSON.stringify(warnings), feedUrl, updatedAt, droneId);
    const updated = db.prepare('SELECT * FROM drones WHERE id = ?').get(droneId);
    const auditEvent = (!previous || elapsedMs >= 30_000 || importantChange)
      ? addEvent(incidentId, 'simulator.telemetry', null, {
        droneId, name: updated.name, state, latitude: Number(lat), longitude: Number(lng),
        battery: Math.round(battery * 10) / 10, warnings, source: 'external',
      }, { broadcast: false }) : null;
    return { updated, auditEvent };
  })();
  const updated = updateResult.updated;
  const payload = { id: updated.id, name: updated.name, state: updated.state, latitude: updated.latitude, longitude: updated.longitude,
    heading: updated.heading, battery: updated.battery, telemetry: parseJson(updated.telemetry_json, {}), warnings: parseJson(updated.warnings_json, []),
    feedStatus: updated.feed_status, feedUrl: updated.feed_url, updatedAt };
  io.to(incidentRoom(incidentId)).emit('drone:updated', payload);
  if (updateResult.auditEvent) io.to(incidentRoom(incidentId)).emit('incident:event', updateResult.auditEvent);
  res.json({ ok: true, updatedAt });
});

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'fieldops-api', time: isoNow() }));

// Socket presence is scoped to a single incident and participant room.
io.use((socket, next) => {
  const session = resolveSession(socket.handshake.auth?.token);
  const requestedIncident = socket.handshake.auth?.incidentId;
  if (!session || session.incident.id !== requestedIncident || session.incident.status !== 'active') return next(new Error('Unauthorized or closed incident session'));
  socket.data.session = session;
  next();
});
io.on('connection', socket => {
  const session = socket.data.session;
  socket.join(incidentRoom(session.incident.id));
  if (session.actorId) {
    socket.join(participantRoom(session.actorId));
    const before = participantRow(session.actorId);
    db.prepare('UPDATE participants SET connected = 1, last_seen_at = ? WHERE id = ?').run(isoNow(), session.actorId);
    const p = participantRow(session.actorId);
    io.to(incidentRoom(session.incident.id)).emit('participant:presence', { id: session.actorId, connected: true, lastSeenAt: p?.last_seen_at });
    if (!before?.connected) addEvent(session.incident.id, 'participant.connected', session.actorId, { name: p?.name });
  }
  socket.on('heartbeat', () => {
    if (session.actorId) db.prepare('UPDATE participants SET last_seen_at = ? WHERE id = ?').run(isoNow(), session.actorId);
  });
  socket.on('disconnect', async () => {
    if (!session.actorId) return;
    const currentIncident = db.prepare('SELECT status FROM incidents WHERE id = ?').get(session.incident.id);
    if (currentIncident?.status !== 'active') return;
    const currentParticipant = db.prepare('SELECT left_at, connected FROM participants WHERE id = ?').get(session.actorId);
    if (currentParticipant?.left_at || !currentParticipant?.connected) return;
    // A participant may have the same session open in multiple tabs. Mark them
    // disconnected only after the last socket for that participant is gone.
    const remainingSockets = await io.in(participantRoom(session.actorId)).fetchSockets();
    if (remainingSockets.length > 0) return;
    const at = isoNow();
    const disconnectEvent = db.transaction(() => {
      const changed = db.prepare('UPDATE participants SET connected = 0, last_seen_at = ? WHERE id = ? AND connected = 1 AND left_at IS NULL').run(at, session.actorId);
      if (!changed.changes) return null;
      return addEvent(session.incident.id, 'participant.disconnected', session.actorId, {}, { broadcast: false });
    })();
    if (disconnectEvent) {
      io.to(incidentRoom(session.incident.id)).emit('participant:presence', { id: session.actorId, connected: false, lastSeenAt: at });
      io.to(incidentRoom(session.incident.id)).emit('incident:event', disconnectEvent);
    }
  });
});

// Local deterministic drone simulator: clearly labelled simulated telemetry, not physical aircraft control.
const simPhase = new Map();
const simAuditBucket = new Map();
setInterval(() => {
  const incidents = db.prepare("SELECT * FROM incidents WHERE status = 'active'").all();
  for (const incident of incidents) {
    const drones = db.prepare('SELECT * FROM drones WHERE incident_id = ?').all(incident.id);
    for (const drone of drones) {
      if (drone.feed_status === 'external') continue;
      const initialPhase = drone.name.endsWith('02') ? 2.35 : 0.65;
      const phase = (simPhase.get(drone.id) ?? initialPhase) + 0.035;
      simPhase.set(drone.id, phase);
      const radius = drone.name.endsWith('02') ? 0.00125 : 0.00085;
      const lat = Math.max(-90, Math.min(90, incident.latitude + Math.sin(phase) * radius));
      const lng = Math.max(-180, Math.min(180, incident.longitude + Math.cos(phase * 0.88) * radius * 1.2));
      const heading = (phase * 57.2958 + 90) % 360;
      const battery = Math.max(18, drone.battery - 0.0018);
      const priorTelemetry = parseJson(drone.telemetry_json, {});
      const telemetry = {
        ...priorTelemetry,
        altitude_m: Math.round((45 + Math.sin(phase * 0.7) * 14) * 10) / 10,
        ground_speed_mps: Math.round((4.8 + Math.cos(phase) * 1.7) * 10) / 10,
        heading_deg: Math.round(heading),
        battery_pct: Math.round(battery * 10) / 10,
        gps_satellites: drone.name.endsWith('02') ? 16 : 17,
        wind_mps: 3.1,
        camera_mode: drone.name.endsWith('02') ? 'THERMAL' : 'RGB',
        link_quality_pct: Math.round(94 + Math.sin(phase) * 4),
        ...(drone.name.endsWith('02') ? { thermal_hotspot_c: Math.round((71 + Math.sin(phase * 0.5) * 5) * 10) / 10 } : {}),
      };
      const warnings = battery < 25 ? ['Battery reserve low — simulated return-to-dock warning'] : [];
      const updatedAt = isoNow();
      db.prepare(`UPDATE drones SET latitude = ?, longitude = ?, heading = ?, battery = ?, telemetry_json = ?, warnings_json = ?, updated_at = ? WHERE id = ?`)
        .run(lat, lng, heading, battery, JSON.stringify(telemetry), JSON.stringify(warnings), updatedAt, drone.id);
      io.to(incidentRoom(incident.id)).emit('drone:updated', {
        id: drone.id, name: drone.name, state: 'AIRBORNE', latitude: lat, longitude: lng, heading,
        battery, telemetry, warnings, feedStatus: 'simulated', updatedAt,
      });
      const auditBucket = Math.floor(Date.now() / 30_000);
      if (simAuditBucket.get(drone.id) !== auditBucket) {
        simAuditBucket.set(drone.id, auditBucket);
        addEvent(incident.id, 'simulator.telemetry', null, { droneId: drone.id, name: drone.name, latitude: lat, longitude: lng, battery: Math.round(battery * 10) / 10, state: 'AIRBORNE' });
      }
    }
  }
}, 2000);

const dist = path.resolve(__dirname, '../client/dist');
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(dist));
  app.get('*', (req, res, next) => req.path.startsWith('/api') ? next() : res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Unexpected server error. Check the server log for details.' });
});

server.listen(PORT, '0.0.0.0', () => console.log(`FieldOps API listening on port ${PORT}`));
