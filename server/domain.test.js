import test from 'node:test';
import assert from 'node:assert/strict';
import { randomToken, hashToken, validCoordinates, finiteNumber, haversineMeters, timingSafeStringEqual } from './domain.js';
import { freshnessState } from '../shared/freshness.js';
import { canSeeMessage, publicParticipant } from './access.js';

test('random incident token has 256 bits of URL-safe entropy', () => {
  const token = randomToken();
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(token, randomToken());
});

test('token hashes are deterministic and do not expose the input', () => {
  const token = randomToken();
  const digest = hashToken(token);
  assert.equal(digest, hashToken(token));
  assert.equal(digest.length, 64);
  assert.notEqual(digest, token);
});

test('simulator secret comparison is exact and rejects type/length mismatches', () => {
  assert.equal(timingSafeStringEqual('a'.repeat(32), 'a'.repeat(32)), true);
  assert.equal(timingSafeStringEqual('a'.repeat(32), 'a'.repeat(31)), false);
  assert.equal(timingSafeStringEqual('secret', null), false);
  assert.equal(timingSafeStringEqual(123, '123'), false);
});

test('strict numeric and coordinate validation rejects null, blanks and booleans', () => {
  assert.equal(finiteNumber(0), true);
  assert.equal(finiteNumber('18.52'), true);
  for (const value of [null, undefined, '', '   ', true, false, [], {}, 'north', Infinity, NaN]) {
    assert.equal(finiteNumber(value), false, `expected ${String(value)} to be invalid`);
  }
  assert.equal(validCoordinates(0, 0), true);
  assert.equal(validCoordinates('18.52', '73.85'), true);
  assert.equal(validCoordinates(90, 180), true);
  assert.equal(validCoordinates(-90, -180), true);
  assert.equal(validCoordinates(91, 0), false);
  assert.equal(validCoordinates(0, 181), false);
  assert.equal(validCoordinates('', 0), false);
  assert.equal(validCoordinates(null, 0), false);
});

test('freshness uses one exact, conservative contract including future timestamps', () => {
  const now = Date.parse('2026-12-11T00:00:00.000Z');
  const age = seconds => new Date(now - seconds * 1000).toISOString();
  assert.equal(freshnessState(null, true, now), 'Unavailable');
  assert.equal(freshnessState('', true, now), 'Unavailable');
  assert.equal(freshnessState('not-a-date', true, now), 'Unavailable');
  assert.equal(freshnessState(age(0), true, now), 'Live');
  assert.equal(freshnessState(age(5), true, now), 'Live');
  assert.equal(freshnessState(age(5.001), true, now), 'Delayed');
  assert.equal(freshnessState(age(15), true, now), 'Delayed');
  assert.equal(freshnessState(age(15.001), true, now), 'Stale');
  assert.equal(freshnessState(age(45), true, now), 'Stale');
  assert.equal(freshnessState(age(46), true, now), 'Stale');
  assert.equal(freshnessState(age(3600), true, now), 'Stale');
  assert.equal(freshnessState(age(1), false, now), 'Disconnected');
  assert.equal(freshnessState(new Date(now + 60_000).toISOString(), true, now), 'Delayed');
});

test('haversine distance is correct for small and antipodal distances', () => {
  assert.equal(haversineMeters({ latitude: 10, longitude: 20 }, { latitude: 10, longitude: 20 }), 0);
  const shortDistance = haversineMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.001 });
  assert.ok(shortDistance > 110 && shortDistance < 112);
  const antipodal = haversineMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 });
  assert.ok(antipodal > 20_000_000 && antipodal < 20_020_000);
});

test('private message audience checks enforce sender, recipient and team membership', () => {
  const direct = { sender_id: 'a', recipient_type: 'person', recipient_id: 'b' };
  assert.equal(canSeeMessage(direct, { role: 'participant', actorId: 'a' }), true);
  assert.equal(canSeeMessage(direct, { role: 'participant', actorId: 'b' }), true);
  assert.equal(canSeeMessage(direct, { role: 'participant', actorId: 'c' }), false);
  assert.equal(canSeeMessage(direct, { role: 'owner', actorId: 'owner' }), true);

  const team = { sender_id: 'a', recipient_type: 'team', recipient_role: 'Police' };
  assert.equal(canSeeMessage(team, { role: 'participant', actorId: 'p', participant: { role: 'Police' } }), true);
  assert.equal(canSeeMessage(team, { role: 'participant', actorId: 'f', participant: { role: 'Fire command' } }), false);
});

test('public participant projection never exposes a session-token hash', () => {
  const safe = publicParticipant({ id: 'p1', name: 'Responder', session_token_hash: 'secret-digest', api_key: 'internal', last_location_event_at: 'internal', connected: 1 });
  assert.equal(safe.id, 'p1');
  assert.equal(safe.name, 'Responder');
  assert.equal(Object.hasOwn(safe, 'session_token_hash'), false);
  assert.equal(Object.hasOwn(safe, 'api_key'), false);
  assert.equal(Object.hasOwn(safe, 'last_location_event_at'), false);
  assert.equal(publicParticipant(null), null);
});
