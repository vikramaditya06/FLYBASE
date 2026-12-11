import crypto from 'node:crypto';
export { freshnessState } from '../shared/freshness.js';

// Opaque, URL-safe bearer secrets. Only SHA-256 digests are stored in the database.
export function randomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function timingSafeStringEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'string' || value.trim() === '') return false;
  return Number.isFinite(Number(value));
}

export function validCoordinates(latitude, longitude) {
  if (!finiteNumber(latitude) || !finiteNumber(longitude)) return false;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function haversineMeters(a, b) {
  const radians = degrees => degrees * Math.PI / 180;
  const dLat = radians(Number(a.latitude) - Number(b.latitude));
  const dLng = radians(Number(a.longitude) - Number(b.longitude));
  const lat1 = radians(Number(a.latitude));
  const lat2 = radians(Number(b.latitude));
  const raw = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const h = Math.max(0, Math.min(1, raw));
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
