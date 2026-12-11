# FieldOps — Multi-pass verification audit trail

**Scope:** The FieldOps implementation in this repository, built against the FlytBase *Live Incident Response: Product Requirements* brief. The pass sequence below records code-review findings, root-cause corrections and the verification evidence available in this environment.

**Sign-off boundary:** The source-level checks listed in Pass 3 complete successfully. A dependency-resolved Vite production build and browser end-to-end run were **not** possible here: dependencies are not installed, the package registry could not be resolved (`EAI_AGAIN registry.npmjs.org`), and `npm run build` therefore stops at `vite: not found`. This is an environment verification blocker, not a successful build. Do not describe this version as end-to-end verified until the setup commands below pass on a machine with npm registry access.

---

## Pass 1 — Initial build & first recheck (detected errors)

A skeptical review of the first implementation identified the following defects and gaps:

| ID | Finding | Impact |
|---|---|---|
| P1-01 | `urgentNotice` and `setUrgentNotice` were referenced in the incident workspace without state declarations. | Render-time failure in the primary workspace. |
| P1-02 | A revoked/closed participant could continue seeing a cached incident snapshot after an authorization failure. | Risk of showing a stale workspace as if access were still valid. |
| P1-03 | A participant could attempt to acknowledge a message outside their recipient audience. | Incorrect read/acknowledgement state and possible information-boundary violation. |
| P1-04 | A participant database row was broadcast directly, including the stored session-token hash. | Credential digest disclosure to other incident participants. |
| P1-05 | Presence state could be set optimistically before a socket existed, could remain online after a server restart, or could be marked offline when another browser tab remained connected. | Inaccurate responder presence. |
| P1-06 | Several numeric fields relied on JavaScript coercion (`Number(null)`, blank strings, booleans) and lacked strict geographic/range checks. | Invalid coordinates and telemetry values could enter the shared picture. |
| P1-07 | External simulator state updates did not consistently commit with their audit event. | Current drone state and history could diverge. |
| P1-08 | Image attachment validation relied on declared MIME type without verifying the actual file signature. | Mismatched or malformed image payloads could be stored. |
| P1-09 | Freshness logic conflated old data with a disconnected source. | A stream could be labelled Disconnected based only on age, or stale data could be mistaken for current. |
| P1-10 | Reviewer/archive UI and write controls were not consistently separated from live participant actions. | Read-only review could expose irrelevant controls or imply that writes were allowed. |
| P1-11 | The earlier five-helper test suite did not exercise the workspace syntax, message-audience policy or public participant projection. | Test evidence was materially narrower than the product's risk surface. |
| P1-12 | A complete production build and browser workflow had not been verified. | The initial delivery overstated verification coverage. |

## Pass 2 — Error correction & second recheck

The following root-cause corrections were applied:

| Finding(s) | Correction |
|---|---|
| P1-01 | Declared urgent-message state, derived pending urgent messages from the current snapshot, added acknowledgement and dismiss behaviour, and ensured the banner is not shown for a closed incident. |
| P1-02 | API responses now use `Cache-Control: no-store`; on authorization/resource-denial statuses (401/403/404/410), the client removes the session and cached snapshot rather than continuing to render it. A transient network failure is shown explicitly as an out-of-date cached view. Voluntary leave also clears local session/snapshot data. |
| P1-03 | Added a centralized `canSeeMessage` policy and apply it before acknowledgement. Duplicate acknowledgements are idempotent; the sender cannot acknowledge their own message; targeted acknowledgement events are emitted only to the relevant audience and incident owner. |
| P1-04 | Added `publicParticipant()` as an allowlist projection and use it for participant broadcasts. Future internal columns are not exposed by default. |
| P1-05 | Participants begin disconnected; socket connection changes them to connected. Disconnect waits for other tabs in the same participant room to be checked before marking offline. Startup reconciliation clears phantom presence after a server restart. Closing revokes non-owner session hashes and disconnects responder sockets. |
| P1-06 | Added strict finite-number and geographic coordinate checks; bounded heading, battery, location accuracy and annotation radius; validated coordinate pairs, drone ownership, telemetry object shape/size and warning arrays. Client drone-request coordinates are checked before submission. |
| P1-07 | External simulator state update and audit-event insertion now share a SQLite transaction. State, warnings, and telemetry changes are recorded on a time interval or important state/warning change. |
| P1-08 | Attachment endpoint validates JPEG/PNG/WebP signatures as well as MIME, caps decoded size at 1 MB, and inserts the attachment and message together transactionally. |
| P1-09 | Extracted a shared browser/server freshness function with explicit states. Prototype thresholds are Live ≤5 s; Delayed >5–15 s; Stale >15 s while connection remains established; Disconnected only for an explicit connection failure; Unavailable when no valid value exists. A future timestamp is Delayed, never Live. |
| P1-10 | Reviewer controls are read-only in the UI and server mutation routes reject reviewers/closed incidents. Export is offered only for a closed incident to the owner or a reviewer. |
| P1-11 | Expanded automated tests to cover access policy, safe participant projection, strict input validation and freshness boundaries. Added syntax, CSS and SQLite schema checks. |
| P1-12 | Explicitly separated source-level checks from the unverified dependency-resolved build/browser run. README and submission notes record the limitation rather than claiming a full build passed. |

Additional second-pass refinements:

- External video freshness is based on playback progress, independently of the drone telemetry timestamp.
- When the Socket.IO viewer connection is lost, the UI marks shared live sources disconnected and preserves last-known values as context.
- Participant geolocation re-samples periodically and retries transient location failures; permission denial stops sharing.
- A direct/team message's current-state view and its timeline events are filtered using the same audience policy.
- Invitation link generation is guarded against React StrictMode's development effect replay so the invite is not rotated twice on mount.
- Simulator initial motion is deterministic; simulator audit checkpoints are rate-bucketed to avoid duplicate records within one interval.

## Pass 3 — Deep verification, edge-case stress & final recheck

### Final corrections made during this pass

1. Moved the participant location-history throttle read inside the same SQLite write transaction as the location update. Concurrent tabs can no longer both make a decision from the same stale throttle value and create duplicate 25-second checkpoints.
2. Made the drone observation request body mandatory at the API boundary. The server no longer relies on the UI's disabled/required controls to prevent an empty request.
3. Re-ran JSX transpilation after the latest workspace/geolocation/invitation changes.

### Verification results

| Check | Command / method | Result |
|---|---|---|
| Unit tests | `npm test` | **PASS — 8/8 tests** |
| Server/shared JS syntax | `node --check` on every `server/*.js`, `shared/*.js` and `vite.config.js` | **PASS** |
| React JSX syntax transpilation | Global TypeScript `transpileModule` with React JSX / ES2022 | **PASS — 0 transpile diagnostics** |
| Frontend semantic diagnostics | TypeScript `checkJs` analysis | **0 non-dependency semantic diagnostics**; 7 module/type diagnostics because React, React Router, Socket.IO client, Leaflet, React Leaflet, Lucide and `react/jsx-runtime` are not installed in this environment |
| CSS parse | PostCSS parser | **PASS — 544 rules / 1,915 declarations parsed** |
| SQLite schema | Python `sqlite3` executes schema from `server/db.js` and inspects tables | **PASS — all 7 tables present** |
| Package manifest | Parse `package.json`; check `dev`, `dev:server`, `dev:client`, `build`, `start`, `test` scripts | **PASS** |
| Dependency availability | `npm view react@18.3.1 version --fetch-retries=0 --fetch-timeout=12000` | **BLOCKED — `EAI_AGAIN registry.npmjs.org`** |
| Production build | `npm run build` | **NOT VERIFIED — `vite: not found` because dependencies could not be installed** |
| Browser E2E | Requires installed React/Vite/server packages and a running DB/API | **NOT RUN — blocked by the same dependency limitation** |

### Edge cases rechecked

- Invitation and responder tokens: 32 cryptographically random bytes, URL-safe encoding, only SHA-256 digests persisted.
- Wrong, null, short, non-string or mismatched simulator secrets.
- Empty strings, whitespace, booleans, arrays, objects, infinities and out-of-range coordinates in numeric inputs.
- Exact freshness boundaries at 5 seconds and 15 seconds; long-old timestamps remain Stale while connected; explicit connection loss yields Disconnected; future timestamps are Delayed; absent/invalid timestamps are Unavailable.
- Direct-message sender/recipient/third-party visibility; team-role visibility; owner visibility.
- Participant broadcast projection excludes token hashes and internal columns.
- Repeated acknowledgements and sender self-acknowledgement behaviour.
- Multi-tab disconnect logic and startup reconciliation for persisted online presence.
- Incident closure: non-owner participant tokens are revoked, responder sockets are disconnected, and reviewer access remains read-only.
- Attachments: file signature/MIME matching, 1 MB cap, incident-scoped retrieval and no-store response.
- Drone requests: both target coordinates required and validated, preferred drone constrained to the same incident, and non-empty request text required.
- External simulator: telemetry must be a JSON object within 256 KB; warning types, heading, battery, state and HTTP(S) feed URL are validated.
- Local simulator coordinates remain within geographic bounds and audit checkpoints are rate-bucketed.

## Sign-off

**Source-level review:** Passes 1–3 are complete. The previously identified code defects were corrected, and the automated/static checks available in this environment pass. No further source-level defect was found by the checks listed above.

**Release verification:** Conditional / incomplete. A full `npm install`, Vite production build, server/API smoke test and multi-browser end-to-end walkthrough must still be run on a machine with package-registry access. Until those commands pass, do not claim that the whole application has been end-to-end verified or use it for actual emergency operations.

## Exact local verification commands

Windows PowerShell:

```powershell
Copy-Item .env.example .env
npm install
npm test
npm run build
npm run dev
```

macOS / Linux / WSL:

```bash
cp .env.example .env
npm install
npm test
npm run build
npm run dev
```

Open `http://localhost:5173`. Test with two separate browser sessions: create an incident as owner; join as an outside responder; share a location; add a hazard/no-go annotation; send a targeted and an urgent message; submit a field observation; send a location-specific drone request; disconnect/reconnect; close the incident; verify responder access is revoked; open the reviewer link and export the archive.
