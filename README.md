# FieldOps — Live Incident Response

A full-stack web MVP for the FlytBase **Live Incident Response** product brief. It creates a single incident workspace that can be shared with outside responders, gives everyone one operational map, combines field observations with simulated drone telemetry, supports incident-scoped communication, and preserves an auditable timeline.

> **Prototype notice:** This is an assignment prototype, not a certified emergency-response system. Do not use it to direct real-world emergency operations. It does not control drones, replace radio/agency command systems, verify responder identity, or provide production-grade availability or safety guarantees.

## 1. Run locally

Requirements: Node.js 20+ (Node 22 recommended) and npm.

In Windows PowerShell:

```powershell
Copy-Item .env.example .env
npm install
npm test
npm run dev
```

On macOS / Linux / WSL:

```bash
cp .env.example .env
npm install
npm test
npm run dev
```

Open `http://localhost:5173`. The Vite development server proxies `/api` and `/socket.io` to the Express API on port `3001`. Before submission, also run `npm run build`; the production server serves `client/dist` when `NODE_ENV=production`.

Production-style run:

```powershell
npm run build
# Set NODE_ENV=production in .env, then:
npm start
```

The Express server serves `client/dist` when `NODE_ENV=production`. SQLite data is stored at `server/data/incident.db` by default. Set `DATABASE_PATH` to change it.

### First walkthrough

1. On the home page, create an incident. The form starts with sample coordinates in Pune; replace them with the real site coordinates for a meaningful map.
2. Copy the invitation link from the creation panel. Open it in another browser or a private window to simulate an external responder.
3. Join with a name, organization and responder role. No permanent account or app installation is required.
4. In the incident workspace, turn on **Share my location** and grant browser location permission. If location permission is unavailable, the participant still appears in the roster but has no live location marker.
5. Use **Annotate** to place a hazard, no-go area, safe zone, staging point, search area or map point. Choose **Move incident marker** to move the incident reference point for everyone.
6. Use **Share field update** to publish an observation and optional photo. Use **Comms** for all-participant, team or direct messages; urgent messages are elevated and can be acknowledged.
7. Use **Request drone observation** to send a location-specific task to the drone team. This sends a request; it does not fly or control an aircraft.
8. As the owner, close the incident. Responder live access is revoked. The owner receives a separate read-only reviewer link and can export the complete JSON record.

For the most representative test, keep the owner in one browser and join as a firefighter, police officer or paramedic in a second browser session.

## 2. What is implemented

| Product area | Implementation |
|---|---|
| Incident lifecycle | Create, live status, elapsed time, move incident reference point, close and retain history |
| Outside access | 256-bit random bearer invitation; no permanent account; name / organization / role captured at join |
| Access boundaries | Incident-scoped session tokens; only token hashes stored; invitation rotation; guest session revocation at closure |
| Presence | Connected / disconnected participant status, leave events, optional browser geolocation, last-known position |
| Shared map | Incident, responders, drones and shared map annotations; hazard/no-go/safe/search circles and point markers |
| Drone state | Two local simulated drones, position, heading, battery, warnings and telemetry |
| Flexible telemetry | Simulator JSON telemetry is not tied to a fixed list of fields; the UI renders every reported key/value |
| Video interface | Clearly labelled local simulated camera placeholder; optional external simulator video URL for supported browser formats |
| Communication | Broadcast, team and direct messages; urgent flag; per-message acknowledgements; targeted messages stay private to their intended audience and incident owner |
| Field observations | Text observation, optional JPEG/PNG/WebP image attachment (up to 1 MB), position context |
| Drone requests | Location-specific request sent to the incident channel / drone operators; no flight-control capability |
| Freshness | Live, Delayed, Stale, Disconnected and Unavailable states |
| Late joiner handover | Operational brief, current participant/drone/marker summary and complete incident snapshot |
| Review | Searchable event timeline, timestamps, participant / drone / location / communication activity and JSON export |
| Closed record | Reviewer access is read-only; write APIs reject closed incidents |
| Responsive web | Phone, tablet and desktop layouts; no native app |

## 3. Requirement traceability

The requirement IDs below refer to the uploaded Product Requirements document.

| Requirement | Product behaviour |
|---|---|
| FR-1.1 | Home page creates an incident. |
| FR-1.2 | Owner receives a transferable, high-entropy invitation URL; invitation can be rotated. |
| FR-1.3 | Guest joins in a browser using a name, organization and role only. |
| FR-1.4 | Participant list shows join/leave and connection state. |
| FR-1.5 | Owner closes the incident; guest sessions and live sockets are revoked. |
| FR-1.6 | Owner, invite and participant credentials are scoped to one incident. |
| FR-2.1 | Header and incident rail show live/closed state and elapsed time. |
| FR-2.2 | Participants can opt in to browser geolocation; the browser re-samples approximately every 5 seconds and last-known location remains on the map with freshness context. |
| FR-2.3 | Drone markers and the drone panel show position, heading, state, telemetry, warnings and feed availability. |
| FR-2.4 | Incident reference location can be moved on the shared map; changes are timestamped. |
| FR-3.1 | Local simulator is included; external simulator events can be ingested through the common HTTP adapter. |
| FR-3.2 | The drone panel groups aircraft state, telemetry, position, video/placeholder and freshness. |
| FR-3.3 | Telemetry is stored as JSON and rendered dynamically. |
| FR-4.1 | Any active participant can share an observation and optional image. |
| FR-4.2 | Broadcast, team and direct messaging plus acknowledgements. |
| FR-4.3 | Shared map annotations identify points and areas. |
| FR-4.4 | Messages, observations and annotations retain incident context and are timestamped in the event record. |
| FR-5.1 | A late joiner immediately receives the current snapshot and operational brief. |
| FR-5.2 | Reviewer can inspect the event timeline and export incident, participant, drone, annotation, message and event data. |
| FR-5.3 | Reviewer token is read-only; application mutation endpoints reject closed records. |
| NFR 8.1 | Freshness is explicit and uses consistent thresholds (see below). |
| NFR 8.2–8.3 | Responsive browser UI, reconnecting Socket.IO client and cached last-known snapshot. |
| NFR 8.4 | Unpredictable, incident-only bearer secrets; closing revokes responder sessions. |
| NFR 8.5 | SQLite append-only event insertion order plus ISO timestamps; no UI edit operation for event records. |

## 4. Architecture

```text
React + Vite + React-Leaflet
  ├─ Home / Create incident
  ├─ Guest join / Reviewer access
  └─ Incident workspace
       ├─ Shared map + annotations
       ├─ Participants + browser location
       ├─ Drone status / telemetry / video slot
       ├─ Operational brief
       ├─ Comms + acknowledgements
       └─ Searchable timeline / JSON export
                │ REST + Socket.IO
                ▼
Express API + Socket.IO server
  ├─ Incident-scoped authentication middleware
  ├─ Presence / message / observation / annotation APIs
  ├─ Reviewer-only read access after closure
  ├─ Simulator HTTP adapter
  └─ Local drone simulator
                │
                ▼
SQLite
  incidents · participants · drones · annotations
  messages · attachments · ordered events
```

### Why this shape

- **Incident as the boundary:** the unit of access, collaboration, history and closure is the incident, not an organization or fleet.
- **Temporary bearer access:** responders are often external and need to join quickly. A random invitation secret avoids an account setup flow; it is stored as a hash. A participant receives a separate session token after joining.
- **One common operating picture:** map entities, annotations, observations, messages and events share one incident ID and common coordinates.
- **Event record plus current state:** tables hold the current participant/drone/annotation state; the ordered `events` table records lifecycle and activity changes. This supports both the live view and review.
- **Open telemetry:** a drone's telemetry is persisted as JSON, not a fixed set of columns. A new simulator field can appear in the panel without a schema migration.
- **No drone control:** the product reads simulator state and relays requests to the operator. Flight decisions remain in Cockpit.

## 5. Freshness contract

The PRD requires consistent thresholds but does not prescribe numeric values. This prototype uses the following thresholds for timestamped live sources:

| State | Rule |
|---|---|
| Live | Most recent update is 5 seconds old or less. |
| Delayed | More than 5 and up to 15 seconds old. |
| Stale | More than 15 seconds old while the source/viewer connection remains established. |
| Disconnected | The source or viewer connection is explicitly known to be down. |
| Unavailable | No value was ever supplied. |

An old timestamp without a confirmed connection failure remains Stale; age alone never implies Disconnected. The last known value remains visible for Stale / Disconnected states, but the status is not presented as Live. The browser computes the age from source timestamps; age alone never implies Disconnected. Loss of the Socket.IO connection marks shared live data as Disconnected. External video freshness is tracked from playback progress separately from drone telemetry. The same thresholds are tested in `server/domain.test.js`.

## 6. Simulator interface

The local simulator creates two aircraft near the incident reference point and publishes updates every two seconds. It is intentionally deterministic enough for a product walkthrough. It generates position, heading, battery, altitude, speed, GPS, wind, camera mode, link quality and a thermal hotspot field for one aircraft. The camera card remains a labelled placeholder because the local simulator does not produce real video.

For an external simulator, set a private `SIMULATOR_API_KEY` in `.env`, then POST updates to:

```http
POST /api/simulator/ingest
Content-Type: application/json
x-simulator-key: <SIMULATOR_API_KEY>
```

Example payload:

```json
{
  "incidentId": "<incident UUID>",
  "droneId": "<drone UUID from the incident snapshot>",
  "state": "AIRBORNE",
  "latitude": 18.5209,
  "longitude": 73.8572,
  "heading": 126,
  "battery": 78.5,
  "telemetry": {
    "altitude_m": 54.2,
    "ground_speed_mps": 5.6,
    "camera_mode": "THERMAL",
    "thermal_hotspot_c": 72.8,
    "gimbal_pitch_deg": -38,
    "new_vendor_field": "accepted without schema change"
  },
  "warnings": ["Wind gust above configured threshold"],
  "feedStatus": "external",
  "feedUrl": "https://simulator.example.test/stream.mp4"
}
```

The incident ID and drone ID are available from the incident snapshot (`GET /api/incidents/:id`) when authenticated as the owner. `feedUrl` is optional; the browser must be able to play the supplied media format. When an aircraft is marked `external`, the local simulator stops overwriting its updates. If the external source stops publishing while the browser connection remains up, its data ages into Stale; Disconnected is reserved for a confirmed connection loss.

## 7. Security and integrity decisions

- Invitation and session credentials are generated from 32 cryptographically random bytes. The database stores SHA-256 hashes, not raw secrets.
- The invitation secret can be rotated; doing so invalidates the earlier invite URL.
- Guest access is limited by incident ID and the authenticated session is resolved against that incident on every API request.
- Direct and team messages are filtered on reads and are emitted only to the intended audience plus the incident owner. The owner/reviewer can audit the complete message history.
- Attachments are small, stored against the incident and served only after incident-scoped authentication with no-store cache headers.
- Closing sets the incident to `closed`, revokes all non-owner participant session hashes and disconnects their sockets. The separately issued reviewer token reads the archive but cannot mutate it.
- Event timestamps are UTC ISO-8601 strings; SQLite autoincrement IDs establish insertion order. The interface provides no event editing/deleting operation.

**Production hardening still required:** verified identity for command roles, a stronger owner authentication mechanism, TLS everywhere, secret rotation and management, access revocation / audit controls for reviewer links, rate-limit tuning, durable backups, tamper-evident or WORM audit retention, monitoring, high availability, privacy/retention policy, and formal security review. SQLite event records are application-level append-only, not cryptographically tamper-proof against a database administrator.

## 8. Assumptions and known limits

- The uploaded brief explicitly excludes real drone hardware, mission planning and drone flight control; the demo uses a local simulator and an external simulator adapter.
- The local camera view is a visual placeholder. Only an external simulator can provide a real video URL in this MVP.
- Names, organizations and selected responder roles are self-declared; this prototype does not verify identity or authority.
- Browser geolocation is opt-in, re-sampled approximately every 5 seconds while enabled, and requires browser permission (and HTTPS outside localhost). The app does not infer a location when permission is unavailable.
- Map tiles are fetched from OpenStreetMap and need a network connection. The last-known incident snapshot remains cached in the current browser session/storage, but offline map tiles are not guaranteed.
- Photos are limited to 1 MB to reduce field-network load. Attachments are not automatically downloaded until their message is displayed.
- The product complements radio/agency systems; it is not a replacement for operational command, dispatch, or emergency instructions.
- Search areas and exclusion areas are represented as circles in this MVP. Polygon drawing, geofencing, crew assignment, voice / push notifications and detailed replay controls are further iterations.

## 9. Tests

```powershell
npm test
```

The included Node test suite has eight tests covering 256-bit invitation-token generation, token hashing and timing-safe simulator secret comparison, strict numeric/coordinate validation, all five freshness states and their boundaries, geodesic distance, targeted-message visibility and safe participant projections. A SQLite schema smoke test and frontend syntax/semantic checks are also documented in `AUDIT_TRAIL.md`. The audit records which checks ran successfully and the environment limitation that prevented a dependency-resolved Vite build in the authoring environment.

## 10. Deploy to Render (public demo)

This repository includes `render.yaml` for a single-service Render deployment. It serves the built React app and Express/Socket.IO API from the same origin. The SQLite database is written to `/var/data/incident.db` on an attached persistent disk.

### Recommended deployment

1. Extract the ZIP and create a new **private GitHub repository** for the project. Do not commit `.env`, database files, invite URLs, participant tokens, or real incident data.
2. Push the project root (the folder containing `package.json` and `render.yaml`) to the GitHub repository.
3. Open [Render](https://dashboard.render.com), choose **New → Blueprint**, and connect that repository. Render reads `render.yaml`.
4. When prompted for `CORS_ORIGINS`, enter the exact public origin shown for your Render service, for example `https://fieldops-live-incident-response.onrender.com` (no trailing slash). If Render assigns a different hostname, use that exact hostname.
5. Create the Blueprint and wait for the build and health check to complete. The health endpoint is `/api/health`.
6. Open the deployed URL, create a test incident, join from a second browser/private window, and test messaging, annotations, drone simulation and closure.

**Important hosting note:** this application uses SQLite on the local filesystem. Render's filesystem is ephemeral unless a persistent disk is attached; Render documents persistent disks as available on paid web-service plans. The included Blueprint therefore uses Render's paid `0.5c-512mb` web-service plan (the current name for the legacy Starter plan) and a persistent disk mounted at `/var/data`. Do not change it to a free instance and assume incident records will persist across restarts/deploys. See [Render web services](https://render.com/docs/web-services), [persistent disks](https://render.com/docs/disks), and [Blueprint YAML reference](https://render.com/docs/blueprint-spec).

### Environment variables

- `NODE_ENV=production` — serves the built frontend from Express.
- `DATABASE_PATH=/var/data/incident.db` — places SQLite data on the persistent disk.
- `CORS_ORIGINS=https://<your-render-hostname>` — exact deployed origin for Socket.IO polling/CORS.
- `SIMULATOR_API_KEY` — generated by Render for the optional external simulator ingestion endpoint. Keep it secret.
- `PORT` — supplied by Render automatically; the server binds to `0.0.0.0`.

### Deploy updates

Commit and push changes to the connected branch. Render redeploys on new commits. Check the service's Events/Logs page if a deployment fails. Persistent disks disable Render's zero-downtime deploy flow; plan restarts/deploys accordingly.

### Local production build check

```bash
npm install
npm test
npm run build
NODE_ENV=production npm start
```

On Windows PowerShell, set production mode for the current terminal with `$env:NODE_ENV = "production"` before `npm start`.

This is an assignment prototype only. Do not use it to coordinate real emergencies or expose real personal/sensitive incident data.
