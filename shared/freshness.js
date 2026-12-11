/**
 * One freshness contract shared by the API and browser.
 * Thresholds are prototype defaults; the product brief requires consistency,
 * but does not prescribe numeric values.
 */
export function freshnessState(updatedAt, connected = true, now = Date.now()) {
  if (updatedAt === null || updatedAt === undefined || updatedAt === '') return 'Unavailable';

  const timestamp = typeof updatedAt === 'number' ? updatedAt : Date.parse(updatedAt);
  if (!Number.isFinite(timestamp)) return 'Unavailable';
  if (!connected) return 'Disconnected';

  const ageSeconds = (now - timestamp) / 1000;
  // A source timestamp in the future must never be presented as Live. A small
  // future skew is shown as Delayed rather than silently trusted.
  if (ageSeconds < 0) return 'Delayed';
  if (ageSeconds <= 5) return 'Live';
  if (ageSeconds <= 15) return 'Delayed';
  return 'Stale';
}
