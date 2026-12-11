import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { freshnessState as freshState } from '../../shared/freshness.js';
import L from 'leaflet';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import {
  Activity, AlertOctagon, AlertTriangle, ArrowUpRight, Check, CheckCheck, ChevronDown,
  ChevronRight, ClipboardList, Clock3, Copy, Crosshair, Download, Eye, Flame, Info, Link2,
  LoaderCircle, LockKeyhole, Map as MapIcon, MapPin, Menu, MessageSquare, Navigation, Paperclip,
  Plane, Plus, Radio, RefreshCw, Search, Send, ShieldAlert, ShieldCheck, Siren, Users, WifiOff, X,
} from 'lucide-react';

const sessionKey = id => `fieldops:session:${id}`;
const inviteBase = token => `${window.location.origin}/join/${token}`;
const api = async (url, options = {}, token = null) => {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) };
  if (token) headers['x-session-token'] = token;
  const response = await fetch(url, { ...options, headers });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    throw Object.assign(new Error(data?.error || `Request failed (${response.status})`), { status: response.status });
  }
  return data;
};
const sendJson = (url, body, token, method = 'POST') => api(url, { method, body: JSON.stringify(body) }, token);
const shortTime = value => value ? new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
const fullTime = value => value ? new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
const elapsed = value => {
  if (!value) return '—';
  const s = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}h ${m}m` : `${m}m ${sec}s`;
};
const freshnessClass = state => state.toLowerCase().replaceAll(' ', '-');
const formatCoordinate = (value, positive, negative) => `${Math.abs(value).toFixed(5)}° ${value < 0 ? negative : positive}`;
const initialForm = { name: 'Warehouse fire — sector 4', ownerName: 'Operations lead', incidentType: 'Fire', siteName: 'Demo industrial site', siteAddress: 'Pune, India · sample coordinates', latitude: '18.5204', longitude: '73.8567' };
const roles = ['Drone operator', 'Fire command', 'Police', 'Paramedic', 'Site security', 'Utility / Hazmat', 'Management', 'Volunteer', 'Field participant', 'Other'];

function Brand({ small = false }) {
  return <div className={`brand ${small ? 'brand-small' : ''}`}><div className="brand-mark"><span /><span /><span /></div><div><strong>FIELDOPS</strong><small>INCIDENT RESPONSE</small></div></div>;
}

function Field({ label, children, hint = '' }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function Home() {
  const [form, setForm] = useState(initialForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const navigate = useNavigate();
  const update = e => setForm(v => ({ ...v, [e.target.name]: e.target.value }));
  const create = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await sendJson('/api/incidents', {
        ...form, latitude: Number(form.latitude), longitude: Number(form.longitude),
      }, null);
      localStorage.setItem(sessionKey(result.incidentId), result.ownerToken);
      sessionStorage.setItem(`fieldops:invite:${result.incidentId}`, inviteBase(result.inviteToken));
      setCreated({ ...result, invite: inviteBase(result.inviteToken) });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return <div className="landing">
    <nav className="landing-nav"><Brand /><div className="nav-meta"><span className="nav-dot" /> RESPONSE NETWORK <span className="nav-divider" /> SECURE WORKSPACE</div></nav>
    <main className="landing-main">
      <section className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-line" /> SHARED SITUATIONAL AWARENESS</div>
        <h1>One incident.<br /><em>One shared picture.</em></h1>
        <p>Bring responders, operators and decision-makers into one live workspace. See the same map, exchange field intelligence and preserve the full incident record.</p>
        <div className="hero-points"><span><MapIcon size={15} /> Shared live map</span><span><Radio size={15} /> Real-time coordination</span><span><ShieldCheck size={15} /> Incident-scoped access</span></div>
        <div className="hero-schematic"><div className="schematic-grid" /><div className="schematic-ring ring-a" /><div className="schematic-ring ring-b" /><div className="schematic-crosshair"><Crosshair size={26} /></div><div className="schematic-tag tag-one">OPS / DRONE LINK <b>ACTIVE</b></div><div className="schematic-tag tag-two">FIELD UNITS <b>CONNECTED</b></div><div className="schematic-coord">18°31'13.4"N&nbsp;&nbsp; 73°51'24.2"E</div></div>
      </section>
      <section className="create-card">
        <div className="card-topline"><div className="section-icon"><Siren size={19} /></div><span className="micro-label">INCIDENT CONTROL / 01</span><span className="secure-label"><LockKeyhole size={12} /> PRIVATE</span></div>
        {!created ? <>
          <div className="form-heading"><h2>Start a response</h2><p>Create a secure incident workspace and invite the people who need to be there.</p></div>
          <form onSubmit={create} className="create-form">
            <Field label="Incident name"><input name="name" value={form.name} onChange={update} required maxLength="100" /></Field>
            <Field label="Owner / operations lead"><input name="ownerName" value={form.ownerName} onChange={update} required maxLength="80" /></Field>
            <div className="form-row"><Field label="Incident type"><select name="incidentType" value={form.incidentType} onChange={update}>{['Fire', 'Medical', 'Security', 'Search & rescue', 'Infrastructure', 'Flood', 'Other'].map(x => <option key={x}>{x}</option>)}</select></Field><Field label="Site / facility"><input name="siteName" value={form.siteName} onChange={update} required /></Field></div>
            <Field label="Site location"><input name="siteAddress" value={form.siteAddress} onChange={update} /></Field>
            <div className="form-row"><Field label="Latitude"><input name="latitude" type="number" min="-90" max="90" step="any" value={form.latitude} onChange={update} required /></Field><Field label="Longitude"><input name="longitude" type="number" min="-180" max="180" step="any" value={form.longitude} onChange={update} required /></Field></div>
            <p className="form-hint"><Info size={13} /> Sample coordinates are prefilled for the demo. Replace them with the actual site position.</p>
            {error && <div className="error-box">{error}</div>}
            <button className="btn btn-primary btn-full" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <Plus size={17} />} CREATE INCIDENT <ArrowUpRight size={16} /></button>
          </form>
          <div className="form-foot"><span><LockKeyhole size={12} /> No account required for invitees</span><span>01 / 03</span></div>
        </> : <div className="created-state">
          <div className="created-check"><Check size={27} /></div><div className="micro-label">WORKSPACE CREATED</div><h2>{form.name}</h2><p>Your incident is active. Share the invitation link with responders. Access is limited to this incident.</p>
          <div className="invite-box"><span>SECURE INVITATION LINK</span><code>{created.invite}</code><button onClick={() => navigator.clipboard?.writeText(created.invite)}><Copy size={14} /> COPY</button></div>
          <button className="btn btn-primary btn-full" onClick={() => navigate(created.incidentUrl)}>OPEN INCIDENT WORKSPACE <ArrowUpRight size={16} /></button>
          <button className="btn btn-quiet btn-full" onClick={() => { setCreated(null); }}>CREATE ANOTHER INCIDENT</button>
        </div>}
      </section>
    </main>
    <footer className="landing-footer"><span>FIELDOPS · LIVE INCIDENT RESPONSE</span><span>SIMULATED ENVIRONMENT <i /> BUILD 1.0</span></footer>
  </div>;
}

function JoinPage() {
  const { token } = useParams(); const [form, setForm] = useState({ name: '', organization: '', role: 'Field participant' });
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const navigate = useNavigate();
  const update = e => setForm(v => ({ ...v, [e.target.name]: e.target.value }));
  const join = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await sendJson(`/api/join/${encodeURIComponent(token)}`, form, null);
      localStorage.setItem(sessionKey(result.incidentId), result.sessionToken);
      navigate(result.incidentUrl);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  return <div className="join-shell"><div className="join-top"><Brand small /><span className="secure-label"><LockKeyhole size={12} /> INCIDENT-SCOPED ACCESS</span></div><section className="join-card">
    <div className="join-symbol"><Users size={24} /></div><div className="micro-label">FIELDOPS / RESPONDER ACCESS</div><h1>Join the response</h1><p>You're joining a secure incident workspace. No account, app install or onboarding is required.</p>
    <form onSubmit={join} className="create-form">
      <Field label="Your name"><input name="name" value={form.name} onChange={update} placeholder="e.g. Alex Morgan" required maxLength="80" autoFocus /></Field>
      <Field label="Organization / team"><input name="organization" value={form.organization} onChange={update} placeholder="e.g. City Fire & Rescue" maxLength="100" /></Field>
      <Field label="Your role"><select name="role" value={form.role} onChange={update}>{roles.map(x => <option key={x}>{x}</option>)}</select></Field>
      {error && <div className="error-box">{error}</div>}
      <button className="btn btn-primary btn-full" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />} ENTER INCIDENT <ArrowUpRight size={16} /></button>
    </form>
    <div className="join-foot"><LockKeyhole size={13} /> This link grants access to one incident only. Access ends when the incident is closed.</div>
  </section><footer className="join-bottom">FIELDOPS · INCIDENT COORDINATION</footer></div>;
}

function ReviewPage() {
  const { token } = useParams(); const navigate = useNavigate(); const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api(`/api/review/${encodeURIComponent(token)}`, { method: 'POST', body: '{}' }).then(result => {
      if (!active) return; localStorage.setItem(sessionKey(result.incidentId), result.sessionToken); navigate(result.incidentUrl, { replace: true });
    }).catch(err => active && setError(err.message));
    return () => { active = false; };
  }, [token, navigate]);
  return <div className="join-shell"><div className="join-top"><Brand small /></div><section className="join-card review-card"><div className="join-symbol"><ClipboardList size={24} /></div><div className="micro-label">READ-ONLY REVIEW ACCESS</div><h1>Opening incident record</h1><p>{error || 'Validating the review link and loading the closed incident timeline…'}</p>{error && <Link to="/" className="btn btn-primary btn-full">RETURN TO FIELDOPS</Link>}</section></div>;
}

function Freshness({ state, compact = false }) {
  return <span className={`freshness ${freshnessClass(state)} ${compact ? 'freshness-compact' : ''}`}><i />{compact ? state.toUpperCase() : state}</span>;
}

function MapClickHandler({ onMapClick }) {
  useMapEvents({ click(e) { onMapClick?.(e.latlng); } });
  return null;
}
function MapCenterUpdater({ center }) {
  const map = useMap();
  useEffect(() => { map.setView(center, map.getZoom(), { animate: true }); }, [map, center[0], center[1]]);
  return null;
}

function pinIcon(kind, label, heading = 0) {
  const map = { drone: 'drone-pin', participant: 'person-pin', owner: 'owner-pin', incident: 'incident-pin', hazard: 'hazard-pin', 'no-go': 'no-go-pin', staging: 'staging-pin', search: 'search-pin', point: 'point-pin', 'safe-zone': 'safe-pin' };
  const letter = kind === 'drone' ? '▲' : kind === 'participant' ? 'P' : kind === 'owner' ? 'O' : kind === 'incident' ? '!' : kind === 'staging' ? 'S' : kind === 'search' ? 'Q' : kind === 'no-go' ? '×' : kind === 'hazard' ? '!' : kind === 'safe-zone' ? '+' : '•';
  return L.divIcon({ className: 'map-div-icon', html: `<div class="${map[kind] || 'point-pin'}" style="${kind === 'drone' ? `transform:rotate(${heading}deg)` : ''}">${letter}</div>`, iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -12] });
}

function IncidentMap({ snapshot, onMapClick, drawing }) {
  const activePeople = snapshot.participants.filter(p => !p.leftAt && p.latitude != null && p.longitude != null);
  const activeAnnotations = snapshot.annotations.filter(a => a.status === 'active');
  return <div className="map-frame">
    <div className="map-toolbar"><div className="map-label"><MapIcon size={14} /> INCIDENT OVERVIEW <span>·</span> {snapshot.incident.siteName}</div><div className="map-tools"><span className="map-tool-item"><i className="legend-dot dot-people" /> PEOPLE</span><span className="map-tool-item"><i className="legend-dot dot-drones" /> DRONES</span><span className="map-tool-item"><i className="legend-dot dot-zone" /> ZONES</span></div></div>
    <MapContainer center={[snapshot.incident.latitude, snapshot.incident.longitude]} zoom={17} zoomControl={false} scrollWheelZoom className="incident-map">
      <MapCenterUpdater center={[snapshot.incident.latitude, snapshot.incident.longitude]} />
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <ZoomControl position="bottomright" />
      <MapClickHandler onMapClick={onMapClick} />
      <Marker position={[snapshot.incident.latitude, snapshot.incident.longitude]} icon={pinIcon('incident')}><Popup><strong>{snapshot.incident.siteName}</strong><br />Incident location</Popup></Marker>
      {activePeople.map(p => <Marker key={p.id} position={[p.latitude, p.longitude]} icon={pinIcon(p.role === 'Incident owner' ? 'owner' : 'participant')}>
        <Popup><strong>{p.name}</strong><br />{p.role} · {p.organization || 'Independent'}<br /><small>Location updated {shortTime(p.locationUpdatedAt)}</small></Popup>
      </Marker>)}
      {snapshot.drones.map(d => <Marker key={d.id} position={[d.latitude, d.longitude]} icon={pinIcon('drone', '', d.heading)}>
        <Popup><strong>{d.name}</strong><br />{d.state} · {Math.round(d.battery)}% battery<br />Heading {Math.round(d.heading)}°</Popup>
      </Marker>)}
      {activeAnnotations.map(a => a.radiusM > 0 ? <Circle key={a.id} center={[a.latitude, a.longitude]} radius={a.radiusM} pathOptions={{ color: a.kind === 'no-go' || a.kind === 'hazard' ? '#e34c4c' : a.kind === 'safe-zone' ? '#2ca779' : '#dfad52', fillOpacity: 0.15, weight: 2 }}>
        <Popup><strong>{a.label}</strong><br />{a.kind.toUpperCase()}<br />{a.description}</Popup>
      </Circle> : <Marker key={a.id} position={[a.latitude, a.longitude]} icon={pinIcon(a.kind)}><Popup><strong>{a.label}</strong><br />{a.kind.toUpperCase()}<br />{a.description}</Popup></Marker>)}
    </MapContainer>
    {drawing && <div className="map-drawing-hint"><Crosshair size={14} /> TAP THE MAP TO PLACE {drawing.label.toUpperCase()} <button onClick={drawing.cancel}><X size={13} /></button></div>}
    <div className="map-coordinates"><span>MAP DATA · OPENSTREETMAP</span><span>WGS84 / LAT-LONG</span></div>
  </div>;
}

function Telemetry({ drone }) {
  const data = drone?.telemetry || {};
  const entries = Object.entries(data);
  if (!entries.length) return <div className="empty-mini">No telemetry fields reported.</div>;
  return <div className="telemetry-grid">{entries.map(([key, value]) => <div className="telemetry-cell" key={key}><span>{key.replaceAll('_', ' ')}</span><strong>{typeof value === 'number' ? (Number.isInteger(value) ? value : value.toFixed(1)) : (value && typeof value === 'object' ? JSON.stringify(value) : String(value))}</strong></div>)}</div>;
}

function DronePanel({ drones, selectedDroneId, onSelect, incident, connected }) {
  const selected = drones.find(d => d.id === selectedDroneId) || drones[0];
  const [videoLastFrameAt, setVideoLastFrameAt] = useState(null);
  const [videoConnected, setVideoConnected] = useState(false);
  useEffect(() => { setVideoLastFrameAt(null); setVideoConnected(false); }, [selected?.id, selected?.feedUrl]);
  if (!selected) return <div className="empty-panel">No drone telemetry available.</div>;
  const state = freshState(selected.updatedAt, connected);
  const videoState = freshState(videoLastFrameAt, videoConnected);
  return <div className="drone-panel">
    <div className="drone-select-row"><div className="micro-label">AIR ASSETS / SIMULATOR</div><select value={selected.id} onChange={e => onSelect(e.target.value)}>{drones.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
    <div className="sim-feed">
      <div className="sim-feed-top"><span><span className="rec-dot" /> {selected.feedUrl ? 'EXTERNAL VIDEO FEED' : 'SIMULATED CAMERA'}</span><span className="feed-pill">{selected.feedUrl ? 'EXTERNAL SOURCE' : 'PLACEHOLDER'}</span><Freshness state={selected.feedUrl ? videoState : 'Unavailable'} compact /></div>
      {selected.feedUrl ? <video className="external-drone-video" src={selected.feedUrl} autoPlay muted playsInline controls onPlaying={() => { setVideoConnected(true); setVideoLastFrameAt(Date.now()); }} onTimeUpdate={() => { setVideoConnected(true); setVideoLastFrameAt(Date.now()); }} onWaiting={() => setVideoConnected(true)} onStalled={() => setVideoConnected(true)} onError={() => setVideoConnected(false)} onEmptied={() => setVideoConnected(false)} /> : <div className={`sim-feed-scene ${selected.name.endsWith('02') ? 'thermal-scene' : ''}`}>
        <div className="scene-scan" /><div className="scene-grid" /><div className="scene-building building-a" /><div className="scene-building building-b" /><div className="scene-building building-c" /><div className="scene-target"><Crosshair size={25} /></div>
        <div className="scene-label label-a">SECTOR 04</div><div className="scene-label label-b">{selected.name.endsWith('02') ? `HOTSPOT ${selected.telemetry?.thermal_hotspot_c ?? '—'}°C` : 'VISUAL TRACKING'}</div>
        <div className="scene-footer"><span>ALT {Math.round(selected.telemetry?.altitude_m || 0)} M</span><span>HDG {Math.round(selected.heading)}°</span><span>{Math.round(selected.battery)}% BAT</span></div>
      </div>}
      <div className="feed-disclaimer"><Info size={12} /> {selected.feedUrl ? 'External simulator feed · browser playback may depend on codec and network support.' : 'Simulator placeholder only — no camera video source is connected.'}</div>
    </div>
    <div className="drone-state-row"><div><span className="micro-label">AIRCRAFT STATE</span><strong><span className="state-led" /> {selected.state}</strong></div><div className="drone-battery"><span className="micro-label">BATTERY</span><strong>{Math.round(selected.battery)}%</strong></div><Freshness state={state} compact /></div>
    {selected.warnings?.length > 0 && <div className="drone-warning"><AlertTriangle size={15} /><div><strong>Aircraft warning</strong>{selected.warnings.map((w, i) => <p key={i}>{w}</p>)}</div></div>}
    <div className="telemetry-head"><span className="micro-label">REPORTED TELEMETRY</span><span className="freshness-text">UPDATED {shortTime(selected.updatedAt)}</span><Freshness state={state} compact /></div>
    <Telemetry drone={selected} />
    <div className="drone-position"><MapPin size={13} /> {selected.latitude.toFixed(5)}, {selected.longitude.toFixed(5)} <span>·</span> {incident.siteName}<Freshness state={state} compact /></div>
  </div>;
}

function ParticipantList({ participants, viewerConnected = true }) {
  return <div className="participant-list">{participants.map(p => {
    const isActive = !p.leftAt; const locState = freshState(p.locationUpdatedAt, !!p.connected && viewerConnected);
    return <div className={`participant-row ${!isActive ? 'participant-left' : ''}`} key={p.id}>
      <div className={`avatar ${avatarTone(p.role)}`}>{initials(p.name)}</div>
      <div className="participant-info"><strong>{p.name}</strong><span>{p.role}{p.organization ? ` · ${p.organization}` : ''}</span></div>
      <div className="participant-status"><i className={p.connected && isActive ? 'online' : 'offline'} title={p.connected ? 'Connected' : 'Disconnected'} />{isActive && <Freshness state={p.locationUpdatedAt ? locState : 'Unavailable'} compact />}{p.stationary && <span className="stationary-tag" title="Location has remained within 5 metres for at least 10 minutes">STILL</span>}</div>
    </div>;
  })}</div>;
}
function initials(name) { return String(name || '?').split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase(); }
function avatarTone(role) { return role?.toLowerCase().includes('fire') ? 'tone-red' : role?.toLowerCase().includes('police') ? 'tone-blue' : role?.toLowerCase().includes('paramedic') ? 'tone-green' : role?.toLowerCase().includes('drone') ? 'tone-violet' : 'tone-amber'; }

function MessageList({ messages, participants, actorId, token, incidentId, onAck, readOnly = false }) {
  const endRef = useRef(null);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), [messages.length]);
  return <div className="message-list">{messages.map(m => {
    const sender = participants.find(p => p.id === m.senderId);
    const mine = actorId === m.senderId;
    return <div className={`message-item ${mine ? 'mine' : ''} ${m.priority === 'urgent' ? 'message-urgent' : ''}`} key={m.id}>
      <div className="message-avatar">{initials(sender?.name || (m.senderId === actorId ? 'Me' : 'Responder'))}</div>
      <div className="message-content"><div className="message-meta"><strong>{mine ? 'You' : sender?.name || 'Responder'}</strong><span>{shortTime(m.createdAt)}</span>{m.priority === 'urgent' && <b className="urgent-tag">URGENT</b>}{m.recipientType !== 'all' && <span className="recipient-tag">{m.recipientType === 'team' ? m.recipientRole : 'Direct'}</span>}</div>
        <p>{m.body}</p>
        {m.attachmentId && <AttachmentImage id={m.attachmentId} token={token} incidentId={incidentId} />}
        {m.latitude != null && m.longitude != null && <div className="message-location"><MapPin size={12} /> {m.latitude.toFixed(5)}, {m.longitude.toFixed(5)}</div>}
        {!readOnly && !mine && m.kind === 'message' && !m.acknowledgements?.includes(actorId) && <button className="ack-btn" onClick={() => onAck(m.id)}><CheckCheck size={12} /> ACKNOWLEDGE</button>}
        {m.acknowledgements?.length > 0 && <span className="ack-state"><CheckCheck size={11} /> {m.acknowledgements.length} acknowledged</span>}
      </div>
    </div>;
  })}<div ref={endRef} /></div>;
}

function AttachmentImage({ id, token, incidentId }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url;
    let cancelled = false;
    fetch(`/api/incidents/${incidentId}/attachments/${id}`, { headers: { 'x-session-token': token } })
      .then(r => r.ok ? r.blob() : null)
      .then(blob => {
        if (blob && !cancelled) { url = URL.createObjectURL(blob); setSrc(url); }
      }).catch(() => {});
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [id, token, incidentId]);
  return src ? <img className="message-image" src={src} alt="Shared field observation" /> : <span className="attachment-loading"><Paperclip size={12} /> Loading attachment…</span>;
}

function EventTimeline({ events, participants }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const list = [...events].reverse().filter(event => {
    const text = `${event.type} ${JSON.stringify(event.payload || {})} ${participants.find(p => p.id === event.actorId)?.name || ''}`.toLowerCase();
    const matchesText = text.includes(query.toLowerCase());
    const matchesCategory = category === 'all' || (category === 'drone' && (event.type.includes('drone') || event.type.includes('simulator'))) || (category === 'people' && event.type.includes('participant')) || (category === 'map' && (event.type.includes('annotation') || event.type.includes('location'))) || (category === 'comms' && (event.type.includes('message') || event.type.includes('observation')));
    return matchesText && matchesCategory;
  });
  return <div className="timeline-list"><div className="timeline-filters"><label><Search size={12} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search the incident record…" /></label><select value={category} onChange={e => setCategory(e.target.value)}><option value="all">All events</option><option value="people">People</option><option value="drone">Drone</option><option value="map">Map</option><option value="comms">Comms</option></select></div>{list.length === 0 ? <div className="empty-mini">No matching events.</div> : list.map(event => {
    const p = participants.find(x => x.id === event.actorId);
    return <div className="timeline-event" key={event.id}><div className={`timeline-icon ${event.type.includes('warning') ? 'timeline-warning' : ''}`}><TimelineIcon type={event.type} /></div><div className="timeline-body"><div><strong>{eventLabel(event.type)}</strong><time title={fullTime(event.occurredAt)}>{shortTime(event.occurredAt)}</time></div><p>{eventDescription(event, p)}</p></div></div>;
  })}</div>;
}
function TimelineIcon({ type }) { if (type.includes('participant')) return <Users size={14} />; if (type.includes('drone') || type.includes('simulator')) return <Plane size={14} />; if (type.includes('annotation')) return <MapPin size={14} />; if (type.includes('message') || type.includes('observation')) return <MessageSquare size={14} />; if (type.includes('closed')) return <LockKeyhole size={14} />; if (type.includes('created')) return <Siren size={14} />; return <Activity size={14} />; }
function eventLabel(type) {
  const labels = { 'incident.created': 'Incident created', 'incident.location_updated': 'Incident location updated', 'participant.joined': 'Responder joined', 'participant.left': 'Responder left', 'participant.connected': 'Connection restored', 'participant.disconnected': 'Responder disconnected', 'participant.location_updated': 'Location updated', 'annotation.created': 'Map annotation added', 'annotation.retired': 'Map annotation retired', 'message.sent': 'Message sent', 'observation.shared': 'Field observation shared', 'drone_request.shared': 'Drone request sent', 'drone.requested': 'Drone team requested', 'simulator.connected': 'Drone simulator connected', 'simulator.telemetry': 'Drone telemetry received', 'incident.closed': 'Incident closed', 'message.acknowledged': 'Message acknowledged' };
  return labels[type] || type.replaceAll('.', ' ').replace(/\b\w/g, c => c.toUpperCase());
}
function eventDescription(e, p) {
  const x = e.payload || {}; const actor = p?.name || (e.actorId ? 'Participant' : 'System');
  if (e.type === 'incident.created') return `${x.name || 'Incident'} opened at ${x.siteName || 'site'}.`;
  if (e.type === 'incident.location_updated') return `Incident reference point moved to ${Number(x.latitude).toFixed(5)}, ${Number(x.longitude).toFixed(5)}.`;
  if (e.type === 'participant.joined') return `${x.name || actor} joined as ${x.role || 'participant'}${x.organization ? ` · ${x.organization}` : ''}.`;
  if (e.type === 'participant.left') return `${x.name || actor} left the incident.`;
  if (e.type === 'annotation.created') return `${actor} marked ${x.label || 'a location'} (${x.kind || 'point'}).`;
  if (e.type === 'annotation.retired') return `${actor} retired ${x.label || 'an annotation'}.`;
  if (e.type === 'message.sent' || e.type === 'observation.shared' || e.type === 'drone_request.shared') return `${actor}: “${x.preview || ''}”`;
  if (e.type === 'drone.requested') return `${actor} asked the drone team: ${x.request || 'Check a location'}`;
  if (e.type === 'simulator.telemetry') return `${x.name || 'Drone'} state ${x.state || 'updated'} · ${Math.round(x.battery || 0)}% battery.`;
  if (e.type === 'message.acknowledged') return `${actor} acknowledged message ${String(x.messageId || '').slice(0, 8)}.`;
  if (e.type === 'incident.closed') return 'Live collaboration ended. A read-only archive is available to authorized reviewers.';
  return x.message || x.name || actor;
}

function Briefing({ snapshot }) {
  const { incident, participants, drones, annotations, events } = snapshot;
  const activePeople = participants.filter(p => !p.leftAt);
  const hazards = annotations.filter(a => a.status === 'active' && ['hazard', 'no-go'].includes(a.kind));
  const lastImportant = [...events].reverse().find(e => !e.type.includes('simulator.telemetry'));
  return <div className="briefing"><div className="brief-stamp"><span>OPERATIONAL BRIEF</span><span>GENERATED {shortTime(new Date().toISOString())}</span></div>
    <h3>{incident.name}</h3><p className="brief-location"><MapPin size={12} /> {incident.siteName} · {incident.siteAddress || 'Site location on map'}</p>
    <div className="brief-metrics"><div><strong>{activePeople.length}</strong><span>ACTIVE RESPONDERS</span></div><div><strong>{drones.length}</strong><span>DRONE ASSETS</span></div><div><strong>{hazards.length}</strong><span>ACTIVE HAZARDS</span></div></div>
    <div className="brief-section"><h4>Current picture</h4><ul><li>{activePeople.length} participants are listed in the incident workspace.</li><li>{drones.length} drone source(s) are reporting position and telemetry.</li><li>{hazards.length ? `${hazards.length} active hazard / exclusion annotation(s) are marked on the map.` : 'No active hazard or exclusion annotations are marked.'}</li></ul></div>
    <div className="brief-section"><h4>Recent operational update</h4><p>{lastImportant ? `${eventLabel(lastImportant.type)} · ${eventDescription(lastImportant, participants.find(p => p.id === lastImportant.actorId))}` : 'No updates have been recorded.'}</p></div>
    <div className="brief-section"><h4>Important reminder</h4><p className="brief-warning"><AlertTriangle size={13} /> Map markers and simulated drone telemetry are situational aids. Confirm critical instructions through the responsible command authority and established radio procedures.</p></div>
  </div>;
}

function Modal({ title, eyebrow, onClose, children, wide = false }) {
  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}><div className={`modal ${wide ? 'modal-wide' : ''}`}>
    <div className="modal-header"><div><div className="micro-label">{eyebrow || 'INCIDENT WORKSPACE'}</div><h2>{title}</h2></div><button className="icon-btn" onClick={onClose}><X size={18} /></button></div>{children}
  </div></div>;
}

function IncidentWorkspace() {
  const { id } = useParams(); const navigate = useNavigate();
  const token = localStorage.getItem(sessionKey(id));
  const [snapshot, setSnapshot] = useState(() => { try { return JSON.parse(localStorage.getItem(`fieldops:snapshot:${id}`) || 'null'); } catch { return null; } }); const snapshotRef = useRef(snapshot); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [socketState, setSocketState] = useState('connecting'); const socketRef = useRef(null);
  const [activeTab, setActiveTab] = useState('brief'); const [selectedDroneId, setSelectedDroneId] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false); const [closeOpen, setCloseOpen] = useState(false); const [closeResult, setCloseResult] = useState(() => localStorage.getItem(`fieldops:reviewer:${id}`));
  const [annotationModal, setAnnotationModal] = useState(null); const [annotationKind, setAnnotationKind] = useState('');
  const [observationOpen, setObservationOpen] = useState(false); const [requestOpen, setRequestOpen] = useState(false); const [sharingLocation, setSharingLocation] = useState(false); const [locError, setLocError] = useState('');
  const [, setFreshClock] = useState(Date.now()); const [notice, setNotice] = useState(''); const [mobileSide, setMobileSide] = useState(false);
  const [urgentNotice, setUrgentNotice] = useState(null); const [dismissedUrgentIds, setDismissedUrgentIds] = useState([]);
  const isOwner = snapshot?.access?.role === 'owner'; const isReadOnly = snapshot?.incident?.status === 'closed' || snapshot?.access?.role === 'reviewer';
  const me = snapshot?.participants.find(p => p.id === snapshot.access.actorId);
  const refresh = useCallback(async () => {
    if (!token) { localStorage.removeItem(`fieldops:snapshot:${id}`); setSnapshot(null); setError('No incident access session is stored in this browser. Open an invitation link or create a new incident.'); setLoading(false); return; }
    try { const data = await api(`/api/incidents/${id}`, {}, token); setSnapshot(data); setError(''); }
    catch (err) {
      if ([401, 403, 404, 410].includes(err.status)) {
        // Do not keep displaying a cached incident after the server has revoked
        // this session or declared the resource unavailable.
        localStorage.removeItem(sessionKey(id));
        localStorage.removeItem(`fieldops:snapshot:${id}`);
        setSnapshot(null);
        setError(err.message || 'Incident access has ended.');
        setNotice('');
      } else if (!snapshotRef.current) setError(err.message);
      else setNotice('Connection unavailable — showing the last received snapshot as potentially out of date.');
    }
    finally { setLoading(false); }
  }, [id, token]);

  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (snapshot) localStorage.setItem(`fieldops:snapshot:${id}`, JSON.stringify(snapshot)); }, [snapshot, id]);
  useEffect(() => {
    if (!snapshot || snapshot.incident?.status !== 'active') { setUrgentNotice(null); return; }
    const actorId = snapshot.access?.actorId;
    const pending = [...(snapshot.messages || [])].reverse().find(message =>
      message.priority === 'urgent' && message.senderId !== actorId
      && !message.acknowledgements?.includes(actorId) && !dismissedUrgentIds.includes(message.id));
    setUrgentNotice(current => pending ? (current?.id === pending.id ? current : pending) : null);
  }, [snapshot?.messages, snapshot?.access?.actorId, snapshot?.incident?.status, dismissedUrgentIds]);
  useEffect(() => { const timer = setInterval(() => setFreshClock(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!token || snapshot?.incident?.status === 'closed') return;
    const socket = io({ auth: { token, incidentId: id }, reconnection: true, reconnectionAttempts: Infinity, reconnectionDelayMax: 5000, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    let checkedAfterSocketFailure = false;
    socket.on('connect', () => { checkedAfterSocketFailure = false; setSocketState('connected'); socket.emit('heartbeat'); refresh(); });
    socket.on('disconnect', () => setSocketState('disconnected'));
    socket.on('connect_error', () => {
      setSocketState('disconnected');
      if (!checkedAfterSocketFailure) { checkedAfterSocketFailure = true; refresh(); }
    });
    socket.on('incident:event', event => {
      setSnapshot(s => s ? ({ ...s, events: s.events.some(e => e.id === event.id) ? s.events : [...s.events, event] }) : s);
      if (!event.type.includes('simulator.telemetry')) {
        refresh();
      }
    });
    socket.on('drone:updated', drone => setSnapshot(s => s ? ({ ...s, drones: s.drones.map(d => d.id === drone.id ? drone : d) }) : s));
    socket.on('participant:location', update => setSnapshot(s => s ? ({ ...s, participants: s.participants.map(p => p.id === update.id ? { ...p, ...update } : p) }) : s));
    socket.on('participant:presence', update => setSnapshot(s => s ? ({ ...s, participants: s.participants.map(p => p.id === update.id ? { ...p, connected: update.connected, lastSeenAt: update.lastSeenAt } : p) }) : s));
    socket.on('participant:removed', update => setSnapshot(s => s ? ({ ...s, participants: s.participants.map(p => p.id === update.id ? { ...p, leftAt: update.leftAt, connected: 0 } : p) }) : s));
    socket.on('participant:updated', () => refresh());
    socket.on('annotation:updated', a => setSnapshot(s => s ? ({ ...s, annotations: s.annotations.some(x => x.id === a.id) ? s.annotations.map(x => x.id === a.id ? a : x) : [...s.annotations, a] }) : s));
    socket.on('annotation:retired', a => setSnapshot(s => s ? ({ ...s, annotations: s.annotations.map(x => x.id === a.id ? { ...x, status: 'retired' } : x) }) : s));
    socket.on('message:new', m => {
      setSnapshot(s => s ? ({ ...s, messages: s.messages.some(x => x.id === m.id) ? s.messages : [...s.messages, m].sort((a,b) => a.createdAt.localeCompare(b.createdAt)) }) : s);
      if (m.priority === 'urgent' && m.senderId !== snapshotRef.current?.access?.actorId) setUrgentNotice(m);
    });
    socket.on('message:acknowledged', update => setSnapshot(s => s ? ({ ...s, messages: s.messages.map(m => m.id === update.messageId ? { ...m, acknowledgements: [...new Set([...(m.acknowledgements || []), update.participantId])] } : m) }) : s));
    socket.on('incident:location', update => setSnapshot(s => s ? ({ ...s, incident: { ...s.incident, latitude: update.latitude, longitude: update.longitude } }) : s));
    socket.on('incident:closed', update => {
      setSnapshot(s => s ? ({ ...s, incident: { ...s.incident, status: 'closed', closedAt: update.closedAt } }) : s);
      setNotice('Incident closed. Live collaboration has stopped.');
      refresh();
    });
    const heartbeat = setInterval(() => socket.connected && socket.emit('heartbeat'), 20_000);
    return () => { clearInterval(heartbeat); socket.disconnect(); socketRef.current = null; };
  }, [id, token, refresh, snapshot?.incident?.status]);

  useEffect(() => {
    if (!sharingLocation || !navigator.geolocation || !token || isReadOnly) return;
    let active = true;
    let inFlight = false;
    const reportError = err => {
      if (!active) return;
      if (err.code === 1) {
        setLocError('Location permission was denied. Enable browser location access to share your position.');
        setSharingLocation(false);
      } else {
        // Transient sensor/network timeouts do not permanently stop location
        // sharing; the next scheduled position request will retry.
        setLocError('Location is temporarily unavailable. Retrying automatically…');
      }
    };
    const reportPosition = position => {
      if (!active) return;
      if (position.coords.accuracy > 10_000) {
        setLocError('Location accuracy is too low to share a reliable map position. Retrying…');
        return;
      }
      setLocError('');
      sendJson(`/api/incidents/${id}/location`, {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
      }, token).catch(err => {
        if (!active) return;
        setLocError(err.message);
        if ([401, 403, 410].includes(err.status)) refresh();
      });
    };
    const requestPosition = () => {
      if (!active || inFlight) return;
      inFlight = true;
      navigator.geolocation.getCurrentPosition(position => {
        inFlight = false;
        reportPosition(position);
      }, err => {
        inFlight = false;
        reportError(err);
      }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 4000 });
    };
    requestPosition();
    const timer = setInterval(requestPosition, 5_000);
    return () => { active = false; clearInterval(timer); };
  }, [sharingLocation, id, token, isReadOnly, refresh]);

  const announce = message => { setNotice(message); setTimeout(() => setNotice(''), 4500); };
  const saveAnnotation = async form => {
    try { const a = await sendJson(`/api/incidents/${id}/annotations`, form, token); setSnapshot(s => ({ ...s, annotations: [...s.annotations, a] })); setAnnotationModal(null); announce('Map annotation shared with the incident.'); }
    catch (err) { announce(err.message); }
  };
  const submitMessage = async form => {
    const result = await sendJson(`/api/incidents/${id}/messages`, form, token);
    setActiveTab('messages'); return result;
  };
  const acknowledge = async messageId => {
    try { await sendJson(`/api/incidents/${id}/messages/${messageId}/ack`, {}, token); setSnapshot(s => ({ ...s, messages: s.messages.map(m => m.id === messageId ? { ...m, acknowledgements: [...new Set([...(m.acknowledgements || []), snapshot.access.actorId])] } : m) })); if (urgentNotice?.id === messageId) setUrgentNotice(null); }
    catch (err) { announce(err.message); }
  };
  const closeIncident = async () => {
    try { const result = await sendJson(`/api/incidents/${id}/close`, { note: 'Closed by incident owner.' }, token); const reviewerLink = `${window.location.origin}${result.reviewerUrl}`; localStorage.setItem(`fieldops:reviewer:${id}`, reviewerLink); setCloseResult(reviewerLink); setCloseOpen(false); await refresh(); }
    catch (err) { announce(err.message); }
  };
  const leaveIncident = async () => {
    try { await sendJson(`/api/incidents/${id}/participants/leave`, {}, token); localStorage.removeItem(sessionKey(id)); localStorage.removeItem(`fieldops:snapshot:${id}`); navigate('/'); }
    catch (err) { announce(err.message); }
  };
  const downloadExport = async () => {
    try { const r = await fetch(`/api/incidents/${id}/export`, { headers: { 'x-session-token': token } }); if (!r.ok) throw new Error('Export failed'); const blob = await r.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `incident-${id}.json`; a.click(); URL.revokeObjectURL(url); }
    catch (err) { announce(err.message); }
  };
  const handleMapClick = async latlng => {
    if (!annotationKind || isReadOnly) return;
    const selectedTool = annotationKind;
    setAnnotationKind('');
    if (selectedTool === 'incident-location') {
      try {
        await sendJson(`/api/incidents/${id}/incident-location`, { latitude: latlng.lat, longitude: latlng.lng }, token);
        setSnapshot(s => ({ ...s, incident: { ...s.incident, latitude: latlng.lat, longitude: latlng.lng } }));
        announce('Incident reference point updated for all participants.');
      } catch (err) { announce(err.message); }
      return;
    }
    const radiusM = ['hazard', 'no-go', 'safe-zone', 'search'].includes(selectedTool) ? (selectedTool === 'search' ? 180 : 100) : 0;
    setAnnotationModal({ latitude: latlng.lat, longitude: latlng.lng, kind: selectedTool, radiusM });
  };
  const chooseAnnotation = kind => { setAnnotationKind(kind); announce(`Tap the map to place a ${kind} marker.`); };
  const visibleParticipants = snapshot?.participants.filter(p => !p.leftAt) || [];
  const staleDrones = snapshot?.drones.filter(d => freshState(d.updatedAt, socketState === 'connected') !== 'Live') || [];

  if (loading) return <div className="loading-shell"><LoaderCircle className="spin" size={30} /><span>CONNECTING TO INCIDENT WORKSPACE</span></div>;
  if (error || !snapshot) return <div className="error-shell"><Brand /><div className="error-card"><AlertOctagon size={28} /><h1>Unable to open this incident</h1><p>{error || 'The incident could not be loaded.'}</p><Link className="btn btn-primary" to="/">RETURN TO FIELDOPS</Link></div></div>;
  const incident = snapshot.incident;
  const elapsedText = incident.status === 'closed' ? `CLOSED ${shortTime(incident.closedAt)}` : `RUNNING ${elapsed(incident.createdAt)}`;

  return <div className="workspace-shell">
    <header className="workspace-header"><div className="header-left"><button className="mobile-menu icon-btn" onClick={() => setMobileSide(v => !v)}><Menu size={18} /></button><Brand small /><span className="header-divider" /><div className="incident-title"><div className="incident-name"><span className="incident-type-icon"><Flame size={13} /></span><strong>{incident.name}</strong><span className={`status-pill ${incident.status === 'closed' ? 'status-closed' : ''}`}><i />{incident.status === 'closed' ? 'CLOSED' : 'LIVE INCIDENT'}</span></div><div className="incident-subtitle">{incident.siteName} <span>·</span> {incident.incidentType.toUpperCase()} <span>·</span> {incident.id.slice(0, 8).toUpperCase()}</div></div></div>
      <div className="header-right"><div className="runtime"><Clock3 size={14} /><span>{elapsedText}</span></div><div className={`connection-pill ${socketState}`}><span />{socketState === 'connected' ? 'SYNCED' : socketState === 'connecting' ? 'CONNECTING' : 'OFFLINE'}</div>{isOwner && incident.status === 'active' && <button className="btn btn-outline btn-small" onClick={() => setInviteOpen(true)}><Link2 size={14} /> INVITE</button>}{isOwner && incident.status === 'active' && <button className="btn btn-danger btn-small" onClick={() => setCloseOpen(true)}><LockKeyhole size={14} /> CLOSE INCIDENT</button>}{incident.status === 'closed' && <button className="btn btn-outline btn-small" onClick={downloadExport}><Download size={14} /> EXPORT RECORD</button>}{!isOwner && incident.status === 'active' && <button className="btn btn-quiet btn-small" onClick={leaveIncident}>LEAVE</button>}</div>
    </header>
    {notice && <div className="notice-toast"><Info size={14} />{notice}<button onClick={() => setNotice('')}><X size={14} /></button></div>}
    {urgentNotice && incident.status === 'active' && <div className="urgent-banner"><AlertOctagon size={16} /><div><strong>URGENT INCIDENT MESSAGE</strong><span>{urgentNotice.body}</span></div><button onClick={() => acknowledge(urgentNotice.id)}><CheckCheck size={13} /> ACKNOWLEDGE</button><button className="urgent-dismiss" onClick={() => { setDismissedUrgentIds(ids => [...new Set([...ids, urgentNotice.id])]); setUrgentNotice(null); }}><X size={14} /></button></div>}
    {incident.status === 'closed' && <div className="closed-banner"><LockKeyhole size={15} /><div><strong>Incident closed · read-only archive</strong><span>Live collaboration and participant access have ended. This record cannot be edited.</span></div>{closeResult && <button onClick={() => navigator.clipboard?.writeText(closeResult)}><Copy size={13} /> COPY REVIEW LINK</button>}<button onClick={downloadExport}><Download size={13} /> EXPORT</button></div>}
    {socketState !== 'connected' && incident.status === 'active' && <div className="offline-banner"><WifiOff size={14} /> Connection interrupted. Live sources are marked disconnected; last-known values remain visible as context while reconnecting…</div>}
    {staleDrones.length > 0 && incident.status === 'active' && <div className="stale-banner"><AlertTriangle size={14} /> {staleDrones.length} drone data stream(s) are not live. Verify before relying on their last reported state.</div>}
    <div className={`workspace-grid ${mobileSide ? 'mobile-side-open' : ''}`}>
      <aside className="left-rail">
        <div className="rail-section rail-incident"><div className="rail-heading"><span className="micro-label">INCIDENT STATUS</span><span className="fresh-indicator"><i />{incident.status.toUpperCase()}</span></div><div className="rail-clock">{elapsed(incident.createdAt)}</div><div className="rail-clock-label">ELAPSED RESPONSE TIME</div><div className="rail-site"><MapPin size={14} /><div><strong>{incident.siteName}</strong><span>{incident.siteAddress || `${incident.latitude.toFixed(4)}, ${incident.longitude.toFixed(4)}`}</span></div></div></div>
        <div className="rail-section"><div className="rail-heading"><span className="micro-label">RESPONDERS</span><span className="count-pill">{visibleParticipants.length}</span></div><ParticipantList participants={snapshot.participants} viewerConnected={socketState === 'connected'} />{incident.status === 'active' && isOwner && <button className="rail-invite" onClick={() => setInviteOpen(true)}><Plus size={14} /> Invite another responder</button>}</div>
        <div className="rail-section rail-drones"><div className="rail-heading"><span className="micro-label">AIR ASSETS</span><span className="count-pill">{snapshot.drones.length}</span></div>{snapshot.drones.map(d => <button className={`drone-list-row ${selectedDroneId === d.id ? 'selected' : ''}`} key={d.id} onClick={() => setSelectedDroneId(d.id)}><span className="drone-mini-icon"><Plane size={14} /></span><span><strong>{d.name}</strong><small>{d.state} · {Math.round(d.battery)}% BAT</small></span><Freshness state={freshState(d.updatedAt, socketState === 'connected')} compact /></button>)}</div>
        {snapshot.annotations.some(a => a.status === 'active') && <div className="rail-section rail-annotations"><div className="rail-heading"><span className="micro-label">ACTIVE MAP MARKERS</span><span className="count-pill">{snapshot.annotations.filter(a => a.status === 'active').length}</span></div>{snapshot.annotations.filter(a => a.status === 'active').map(a => <div className="annotation-list-row" key={a.id}><span className={`annotation-chip ${a.kind}`}>{a.kind === 'staging' ? 'S' : a.kind === 'search' ? 'Q' : a.kind === 'safe-zone' ? '+' : '!'}</span><span><strong>{a.label}</strong><small>{a.kind.toUpperCase()}</small></span>{!isReadOnly && <button title="Retire marker" onClick={async () => { try { await sendJson(`/api/incidents/${id}/annotations/${a.id}/retire`, {}, token); setSnapshot(s => ({ ...s, annotations: s.annotations.map(x => x.id === a.id ? { ...x, status: 'retired' } : x) })); } catch (err) { announce(err.message); } }}><X size={12} /></button>}</div>)}</div>}
        <div className="rail-bottom"><ShieldCheck size={14} /><span>Access limited to this incident</span></div>
      </aside>
      <main className="map-column">
        <div className="main-toolbar"><div className="main-view-title"><span className="live-square"><i /></span><div><strong>COMMON OPERATING PICTURE</strong><small>All responders · shared coordinates · {incident.status === 'closed' ? 'archived' : 'live updates'}</small></div></div><div className="main-actions">
          <button className={`btn btn-quiet btn-small ${sharingLocation ? 'location-on' : ''}`} disabled={isReadOnly} onClick={() => { setLocError(''); setSharingLocation(v => !v); }}><Navigation size={14} /> {sharingLocation ? 'SHARING LOCATION' : 'SHARE MY LOCATION'}</button>
          <div className="annotate-menu"><button className="btn btn-outline btn-small" disabled={isReadOnly} onClick={e => { const el = e.currentTarget.nextSibling; el.classList.toggle('show'); }}><Plus size={14} /> ANNOTATE <ChevronDown size={13} /></button><div className="annotate-dropdown">{[['incident-location','Move incident marker'],['hazard','Hazard zone'],['no-go','No-go area'],['safe-zone','Safe zone'],['staging','Staging point'],['search','Search area'],['point','Map point']].map(([k,v]) => <button key={k} onClick={() => { chooseAnnotation(k); document.querySelector('.annotate-dropdown')?.classList.remove('show'); }}><span className={`annotation-chip ${k}`}>{k === 'hazard' || k === 'no-go' ? '!' : k === 'staging' ? 'S' : k === 'search' ? 'Q' : k === 'safe-zone' ? '+' : '•'}</span>{v}</button>)}</div></div>
        </div></div>
        {locError && <div className="inline-warning"><AlertTriangle size={13} /> {locError}</div>}
        <IncidentMap snapshot={snapshot} drawing={annotationKind ? { label: annotationKind, cancel: () => setAnnotationKind('') } : null} onMapClick={handleMapClick} />
        <div className="map-legend-row"><span><i className="legend-dot dot-incident" /> INCIDENT SITE</span><span><i className="legend-dot dot-people" /> RESPONDERS</span><span><i className="legend-dot dot-drones" /> DRONES</span><span><i className="legend-dot dot-zone" /> ACTIVE ANNOTATIONS</span><span className="map-last-update"><RefreshCw size={11} /> DATA REFRESHES AUTOMATICALLY</span></div>
        <div className="below-map"><div className="map-coord-card"><div className="coord-icon"><Crosshair size={17} /></div><div><span className="micro-label">INCIDENT REFERENCE POINT</span><strong>{formatCoordinate(incident.latitude, 'N', 'S')} / {formatCoordinate(incident.longitude, 'E', 'W')}</strong></div></div><div className="map-coord-card"><div className="coord-icon coord-amber"><ShieldAlert size={17} /></div><div><span className="micro-label">ACTIVE SAFETY MARKERS</span><strong>{snapshot.annotations.filter(a => a.status === 'active').length} map annotations</strong></div></div><button className="request-drone-card" disabled={isReadOnly} onClick={() => setRequestOpen(true)}><div className="request-icon"><Eye size={17} /></div><div><span className="micro-label">NEED AN AERIAL VIEW?</span><strong>Request drone observation</strong></div><ChevronRight size={16} /></button></div>
      </main>
      <aside className="right-rail">
        <div className="right-tabs"><button className={activeTab === 'brief' ? 'active' : ''} onClick={() => setActiveTab('brief')}><ClipboardList size={14} /> BRIEF</button><button className={activeTab === 'messages' ? 'active' : ''} onClick={() => setActiveTab('messages')}><MessageSquare size={14} /> COMMS <span className="tab-count">{snapshot.messages.length}</span></button><button className={activeTab === 'timeline' ? 'active' : ''} onClick={() => setActiveTab('timeline')}><Activity size={14} /> LOG</button></div>
        {activeTab === 'brief' && <div className="right-content"><Briefing snapshot={snapshot} /><div className="right-drone-summary"><div className="rail-heading"><span className="micro-label">SELECTED AIR ASSET</span><span className="mini-badge">SIM</span></div><DronePanel drones={snapshot.drones} selectedDroneId={selectedDroneId} onSelect={setSelectedDroneId} incident={incident} connected={socketState === 'connected'} /></div></div>}
        {activeTab === 'messages' && <div className="comms-panel"><div className="comms-title"><div><span className="micro-label">INCIDENT CHANNEL</span><strong>Response coordination</strong></div><span className="connection-mini"><i /> {socketState === 'connected' ? 'CONNECTED' : 'RECONNECTING'}</span></div><MessageList messages={snapshot.messages} participants={snapshot.participants} actorId={snapshot.access.actorId} token={token} incidentId={id} onAck={acknowledge} readOnly={isReadOnly} />{!isReadOnly ? <MessageComposer participants={visibleParticipants} actorId={snapshot.access.actorId} onSend={submitMessage} onError={announce} /> : <div className="readonly-composer"><LockKeyhole size={14} /> Archive is read-only</div>}</div>}
        {activeTab === 'timeline' && <div className="timeline-panel"><div className="timeline-head"><div><span className="micro-label">AUDIT TRAIL</span><strong>Incident activity</strong></div>{incident.status === 'closed' && (isOwner || snapshot.access.role === 'reviewer') && <button className="icon-btn icon-btn-small" onClick={downloadExport} title="Export JSON"><Download size={15} /></button>}</div><EventTimeline events={snapshot.events} participants={snapshot.participants} /></div>}
      </aside>
    </div>
    {inviteOpen && <InviteModal onClose={() => setInviteOpen(false)} incidentId={id} token={token} />}
    {closeOpen && <Modal title="Close this incident?" eyebrow="INCIDENT CONTROL / END RESPONSE" onClose={() => setCloseOpen(false)}><div className="confirm-copy"><div className="confirm-icon"><LockKeyhole size={21} /></div><p>Closing the incident ends live collaboration and revokes participant access. The owner retains the record, and a separate read-only reviewer link will be issued.</p><ul><li>Responders can no longer send updates or share locations.</li><li>The event history is preserved and cannot be edited.</li><li>Use the reviewer link to grant read-only archive access.</li></ul></div><div className="modal-actions"><button className="btn btn-quiet" onClick={() => setCloseOpen(false)}>CANCEL</button><button className="btn btn-danger" onClick={closeIncident}><LockKeyhole size={14} /> CLOSE INCIDENT</button></div></Modal>}
    {annotationModal && <AnnotationModal data={annotationModal} onClose={() => setAnnotationModal(null)} onSave={saveAnnotation} />}
    {observationOpen && <ObservationModal defaultLocation={{ latitude: me?.latitude ?? incident.latitude, longitude: me?.longitude ?? incident.longitude }} onClose={() => setObservationOpen(false)} onSave={async data => { try { await sendJson(`/api/incidents/${id}/observations`, data, token); setObservationOpen(false); setActiveTab('messages'); announce('Observation shared with everyone in the incident.'); } catch (err) { announce(err.message); } }} />}
    {requestOpen && <RequestModal drones={snapshot.drones} incident={incident} onClose={() => setRequestOpen(false)} onSave={async data => { try { await sendJson(`/api/incidents/${id}/drone-requests`, data, token); setRequestOpen(false); setActiveTab('messages'); announce('Drone observation request sent.'); } catch (err) { announce(err.message); } }} />}
    <button className="floating-observe" disabled={isReadOnly} onClick={() => setObservationOpen(true)}><Plus size={18} /><span>SHARE FIELD UPDATE</span></button>
    <button className="mobile-side-close" onClick={() => setMobileSide(false)}><X size={16} /> Close panel</button>
  </div>;
}

function MessageComposer({ participants, actorId, onSend, onError }) {
  const [body, setBody] = useState(''); const [recipientType, setRecipientType] = useState('all'); const [recipientId, setRecipientId] = useState(''); const [recipientRole, setRecipientRole] = useState('Fire command'); const [priority, setPriority] = useState('normal'); const [sending, setSending] = useState(false);
  const submit = async e => { e.preventDefault(); if (!body.trim()) return; setSending(true); try { await onSend({ body: body.trim(), recipientType, recipientId: recipientType === 'person' ? recipientId : undefined, recipientRole: recipientType === 'team' ? recipientRole : undefined, priority }); setBody(''); } catch (err) { onError(err.message); } finally { setSending(false); } };
  return <form className="message-composer" onSubmit={submit}><div className="composer-options"><select value={recipientType} onChange={e => setRecipientType(e.target.value)}><option value="all">To everyone</option><option value="team">To a team</option><option value="person">Direct message</option></select>{recipientType === 'person' && <select value={recipientId} onChange={e => setRecipientId(e.target.value)} required><option value="">Choose responder</option>{participants.filter(p => p.id !== actorId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}{recipientType === 'team' && <select value={recipientRole} onChange={e => setRecipientRole(e.target.value)}>{roles.map(r => <option key={r}>{r}</option>)}</select>}<label className={`priority-toggle ${priority === 'urgent' ? 'priority-active' : ''}`}><input type="checkbox" checked={priority === 'urgent'} onChange={e => setPriority(e.target.checked ? 'urgent' : 'normal')} /> <AlertTriangle size={12} /> URGENT</label></div><div className="composer-input"><textarea value={body} onChange={e => setBody(e.target.value)} placeholder="Send a short operational update…" maxLength={1200} rows={2} /><button type="submit" disabled={sending || !body.trim() || (recipientType === 'person' && !recipientId)}><Send size={15} /></button></div><div className="composer-foot"><span>Keep messages short and actionable.</span><span>{body.length}/1200</span></div></form>;
}

function InviteModal({ onClose, incidentId, token }) {
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState('');
  const [loadingLink, setLoadingLink] = useState(false);
  const [error, setError] = useState('');
  const autoGenerateStarted = useRef(false);
  const generate = useCallback(async () => {
    setLoadingLink(true); setError('');
    try {
      const result = await sendJson(`/api/incidents/${incidentId}/invite`, {}, token);
      const next = inviteBase(result.inviteToken);
      sessionStorage.setItem(`fieldops:invite:${incidentId}`, next);
      setLink(next); setCopied(false);
    } catch (err) { setError(err.message); }
    finally { setLoadingLink(false); }
  }, [incidentId, token]);
  useEffect(() => {
    const saved = sessionStorage.getItem(`fieldops:invite:${incidentId}`);
    if (saved) setLink(saved);
    else if (!autoGenerateStarted.current) {
      // React StrictMode replays effects in development; rotate the invite only once.
      autoGenerateStarted.current = true;
      generate();
    }
  }, [incidentId, generate]);
  return <Modal title="Bring responders in" eyebrow="SECURE ACCESS / INVITATIONS" onClose={onClose}><div className="invite-modal-copy"><div className="invite-illustration"><Link2 size={22} /><span /><span /><span /></div><p>Share the incident invitation link through any channel. Invitees can join in seconds using a browser, without an account or app install.</p>{link ? <div className="invite-box"><span>INCIDENT INVITATION</span><code>{link}</code><button onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); }}><Copy size={13} /> {copied ? 'COPIED' : 'COPY LINK'}</button></div> : <div className="info-box"><Info size={15} /><div><strong>{loadingLink ? 'Generating secure invitation…' : 'No invitation link available.'}</strong><p>{error || 'A new incident-scoped link can be generated. Generating a new link invalidates the previously issued link.'}</p></div></div>}{error && <div className="error-box">{error}</div>}<div className="invite-actions"><button className="btn btn-outline btn-small" onClick={generate} disabled={loadingLink}><RefreshCw size={13} /> GENERATE NEW LINK</button></div><div className="invite-security"><LockKeyhole size={14} /><span>LINK GRANTS ACCESS TO THIS INCIDENT ONLY · ACCESS EXPIRES WHEN CLOSED</span></div></div></Modal>;
}

function AnnotationModal({ data, onClose, onSave }) {
  const defaults = { hazard: 'Potential hazard', 'no-go': 'No-go area', 'safe-zone': 'Safe zone', staging: 'Staging point', search: 'Search area', point: 'Operational point' };
  const [label, setLabel] = useState(defaults[data.kind] || 'Map annotation'); const [description, setDescription] = useState(''); const [radiusM, setRadiusM] = useState(data.radiusM || 0); const [saving, setSaving] = useState(false);
  const save = async () => { setSaving(true); await onSave({ ...data, label, description, radiusM: Number(radiusM) }); setSaving(false); };
  return <Modal title="Add map annotation" eyebrow="COMMON OPERATING PICTURE / MAP MARKUP" onClose={onClose}><div className="modal-form"><div className="annotation-type-row"><span className={`annotation-chip ${data.kind}`}>{data.kind === 'staging' ? 'S' : data.kind === 'search' ? 'Q' : data.kind === 'safe-zone' ? '+' : '!'}</span><div><strong>{data.kind.replaceAll('-', ' ').toUpperCase()}</strong><span>Shared with all incident participants</span></div></div><Field label="Label"><input value={label} onChange={e => setLabel(e.target.value)} maxLength="100" /></Field><Field label="Description / context"><textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} placeholder="What should responders know about this location?" /></Field>{data.radiusM > 0 && <Field label={`Area radius · ${radiusM} metres`}><input type="range" min="25" max="500" step="25" value={radiusM} onChange={e => setRadiusM(e.target.value)} /></Field>}<div className="coordinate-note"><Crosshair size={13} /> {data.latitude.toFixed(6)}, {data.longitude.toFixed(6)}</div><div className="modal-actions"><button className="btn btn-quiet" onClick={onClose}>CANCEL</button><button className="btn btn-primary" onClick={save} disabled={!label.trim() || saving}>{saving ? 'SAVING…' : 'SHARE ANNOTATION'}</button></div></div></Modal>;
}

function ObservationModal({ defaultLocation, onClose, onSave }) {
  const [body, setBody] = useState(''); const [imageDataUrl, setImageDataUrl] = useState(''); const [fileName, setFileName] = useState(''); const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const fileChange = e => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 1_000_000) { setError('Choose an image smaller than 1 MB.'); return; } if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('Only JPEG, PNG and WebP images are supported.'); return; } const reader = new FileReader(); reader.onload = () => { setImageDataUrl(String(reader.result)); setFileName(file.name); }; reader.readAsDataURL(file); };
  const submit = async () => { setSaving(true); await onSave({ body, imageDataUrl: imageDataUrl || undefined, latitude: defaultLocation?.latitude, longitude: defaultLocation?.longitude }); setSaving(false); };
  return <Modal title="Share a field observation" eyebrow="FIELD INTELLIGENCE / BROADCAST" onClose={onClose}><div className="modal-form"><p className="modal-intro">Share what you can see from the ground. Add a short description and an optional compressed photo so the observation remains tied to the incident record.</p><Field label="What are you seeing?"><textarea value={body} onChange={e => setBody(e.target.value)} rows={4} maxLength={1200} placeholder="Describe the condition, location or change…" autoFocus /></Field><label className="upload-field"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={fileChange} /><Paperclip size={16} /><span>{fileName || 'ATTACH PHOTO (OPTIONAL)'}</span><small>JPG / PNG / WebP · 1 MB max</small></label>{error && <div className="error-box">{error}</div>}{imageDataUrl && <img className="upload-preview" src={imageDataUrl} alt="Selected field attachment" />}<div className="modal-actions"><button className="btn btn-quiet" onClick={onClose}>CANCEL</button><button className="btn btn-primary" disabled={!body.trim() || saving} onClick={submit}>{saving ? 'SHARING…' : 'SHARE WITH EVERYONE'} <Send size={14} /></button></div></div></Modal>;
}

function RequestModal({ drones, incident, onClose, onSave }) {
  const [body, setBody] = useState('Please inspect this location and report what you observe.');
  const [droneId, setDroneId] = useState('');
  const [latitude, setLatitude] = useState(String(incident.latitude));
  const [longitude, setLongitude] = useState(String(incident.longitude));
  const [saving, setSaving] = useState(false);
  const [coordinateError, setCoordinateError] = useState('');
  const submit = async () => {
    const latText = latitude.trim();
    const lngText = longitude.trim();
    const lat = Number(latText);
    const lng = Number(lngText);
    if (!latText || !lngText || !Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setCoordinateError('Enter both valid coordinates (latitude −90 to 90; longitude −180 to 180).');
      return;
    }
    setCoordinateError('');
    setSaving(true);
    try { await onSave({ body: body.trim(), droneId: droneId || undefined, latitude: lat, longitude: lng }); }
    finally { setSaving(false); }
  };
  return <Modal title="Request an aerial observation" eyebrow="DRONE TEAM / TASK REQUEST" onClose={onClose}><div className="modal-form"><p className="modal-intro">Send a location-specific request to the drone operators. This does not control the aircraft; flight decisions remain with the operator in Cockpit.</p><Field label="Request"><textarea rows={3} value={body} onChange={e => setBody(e.target.value)} maxLength={500} /></Field><Field label="Preferred aircraft"><select value={droneId} onChange={e => setDroneId(e.target.value)}><option value="">Any available drone</option>{drones.map(d => <option value={d.id} key={d.id}>{d.name}</option>)}</select></Field><div className="form-row"><Field label="Latitude"><input type="number" min="-90" max="90" step="any" value={latitude} onChange={e => setLatitude(e.target.value)} /></Field><Field label="Longitude"><input type="number" min="-180" max="180" step="any" value={longitude} onChange={e => setLongitude(e.target.value)} /></Field></div>{coordinateError && <div className="error-box">{coordinateError}</div>}<div className="modal-actions"><button className="btn btn-quiet" onClick={onClose}>CANCEL</button><button className="btn btn-primary" disabled={!body.trim() || saving} onClick={submit}>{saving ? 'SENDING…' : 'SEND REQUEST'} <Send size={14} /></button></div></div></Modal>;
}

function App() {
  return <Routes><Route path="/" element={<Home />} /><Route path="/join/:token" element={<JoinPage />} /><Route path="/review/:token" element={<ReviewPage />} /><Route path="/incident/:id" element={<IncidentWorkspace />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>;
}

export default App;
