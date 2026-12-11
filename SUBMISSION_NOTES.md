# Product and engineering notes

## Product interpretation

The problem is not a lack of another chat tool. It is that several organizations are making time-sensitive decisions from different partial and aging views. The main product primitive is therefore an **incident-scoped common operating picture**: every person, drone, observation, annotation and conversation belongs to one live incident and one timeline.

The most important path is deliberately short:

1. An owner opens an incident and receives an invitation URL.
2. An external responder follows the link, enters a name/team/role and lands in the current incident snapshot.
3. The responder sees the same map and freshness states as the rest of the team, shares field observations and participates in the relevant channel.
4. The incident owner closes the response; live access stops while a separate read-only review path remains.

## Main decisions and trade-offs

### Access without accounts
A 256-bit random bearer invitation is the simplest way to bring external responders in quickly. The raw secret is only returned once and only its hash is persisted. The link is a capability: anyone who obtains it can join that one incident. This is the right speed/security trade-off for a prototype, but production should consider per-person invitations, expiration, revocation, optional verification and stricter command-role controls.

### Shared coordinates over textual descriptions
The map is the common reference for responder positions, aircraft, the incident point and shared annotations. A marker can be revised or retired, so an old no-go boundary does not silently remain current after the situation changes.

### Current state and event history are separate
The database stores current participant/drone/annotation state for fast workspace rendering, while an ordered event table records changes and communications for late joiners and review. Message rows hold the full message and acknowledgement state; event rows provide an ordered narrative. Direct/team communications are filtered so they do not leak into the wrong responder's view.

### Freshness is a safety feature
A timestamp alone is not enough. Each live stream is assigned one of five visible states. The thresholds are explicit and consistent in the prototype. Age alone produces Stale, not Disconnected; Disconnected requires a known source/viewer connection failure. External video uses its own playback-progress timestamp instead of reusing drone telemetry freshness. Last-known values stay available as context, but stale/disconnected data cannot look live.

### Simulator boundary
The UI does not control aircraft. A local simulator makes the demo immediately usable, while `/api/simulator/ingest` defines a source-neutral integration contract with flexible telemetry. Real camera footage is not fabricated; the empty local camera card is labelled as a simulator placeholder.

### Closure and review
Once closed, active participant session hashes are revoked and active sockets are disconnected. The owner retains the archive and can issue a separate read-only reviewer link. This resolves the product's need to end live access while preserving a controlled review workflow.

## What I would validate next

- Measure median and p95 time from invitation click to the first useful map view on a constrained mobile connection.
- Run multi-browser tests for 20–50 participants, including join/leave/reconnect races and targeted-message privacy.
- Simulate 5 s and 15 s update boundaries and explicit source/viewer disconnects; verify the UI shows Live / Delayed / Stale / Disconnected without treating age alone as a disconnect.
- Test external simulator payloads with several non-overlapping telemetry schemas and supported video codecs.
- Conduct a field usability test with a phone in one hand and a deliberately short task: join, locate a no-go boundary, acknowledge a pull-back message and share an observation.
- Verify that a late joiner can reconstruct the first operational decisions from the brief and timeline without verbal handover.
- Verify that a reviewer can find a selected event by time, actor, type and message content and export the complete record.

## Explicit non-goals preserved

No real drone hardware, flight planning/control, permanent organization directory, native mobile app, agency radio replacement or command authority logic is implemented. The product provides shared information and context; authorized responders remain responsible for operational decisions.


## Verification status

See `AUDIT_TRAIL.md` for the three-pass review, detected-error log, corrections, command-by-command checks and the explicit limitation that a full Vite build / browser integration run could not be completed in the authoring environment because npm registry DNS resolution failed.
