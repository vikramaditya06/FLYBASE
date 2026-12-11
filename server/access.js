/** Access policy for incident-scoped message visibility. */
export function canSeeMessage(row, session) {
  if (!row || !session) return false;
  if (session.role === 'owner' || session.role === 'reviewer') return true;
  if (row.sender_id === session.actorId) return true;
  if (row.recipient_type === 'all') return true;
  if (row.recipient_type === 'person') return row.recipient_id === session.actorId;
  if (row.recipient_type === 'team') return row.recipient_role === session.participant?.role;
  return false;
}

/** A safe participant projection: never return a stored credential digest. */
export function publicParticipant(row) {
  if (!row) return null;
  // Allowlist public fields instead of relying on a denylist that could miss a
  // future credential or internal database column.
  const fields = [
    'id', 'incident_id', 'name', 'organization', 'role', 'joined_at', 'left_at',
    'connected', 'last_seen_at', 'latitude', 'longitude', 'location_accuracy',
    'location_updated_at',
  ];
  return Object.fromEntries(fields.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));
}
