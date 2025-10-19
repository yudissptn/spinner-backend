
# Spin Wheel Backend - Generation Prompt (Rewritten & Spec-Complete)

This prompt instructs an AI scaffold/code generator to produce a **deterministic, secure, TypeScript** backend for a real‑time spin‑wheel app. It must be runnable locally with HTTPS (self‑signed), containerized, and include tests and clear README.

---

## Tech Stack & Versions (pin explicitly)
- **Node.js**: 20.x LTS
- **Package manager**: npm
- **TypeScript**: ^5.6
- **Module system**: ESM
- **Runtime**: Express ^4 + **Socket.IO** ^4 (server + matching client version in examples)
- **Validation**: Zod ^3 (or TypeBox + Ajv; prefer Zod)
- **Testing**: Vitest ^2 + supertest ^7 + socket.io-client ^4 for WS tests
- **Lint/Format**: ESLint + Prettier
- **Env**: dotenv ^16
- **Rate limiting**: express-rate-limit ^7
- **HTTPS (dev)**: self‑signed certs (PEM files) with HTTP fallback **only in development**

> Ensure package.json pins versions with carets as shown and add `engines.node: ">=20 <21"`.

---

## Requirements Overview
- Create and manage **rooms** where an **admin** and **viewers** connect.
- Viewers choose a **display name** on first load; the server tracks connected users per room.
- The spin result is **deterministic** based on a provided seed; server computes and broadcasts the result.
- Optional room flag: **removeOnSelect** - when true, the selected option is removed server‑side after each spin.
- Provide **REST** for minimal admin ops and **WebSocket** for real‑time events/state.
- Provide **robust validation**, **consistent error envelopes**, **rate limiting**, **clear presence semantics**, and **tests** (happy + negative paths).
- Ship with **Dockerfile**, **docker-compose.yml**, **self‑signed cert generation script**, and a production‑safe configuration surface.

---

## Project Structure
```
/ (repo root)
- src/
  - server.ts                # entrypoint (loads HTTPS/HTTP, Express, Socket.IO)
  - config.ts                # env/config loading & defaults
  - logger.ts                # simple pino-like or console wrapper w/ redaction
  - types/
    - api.ts                 # request/response types
    - domain.ts              # Room/User/Option types
  - validation/
    - schemas.ts             # zod schemas
    - middleware.ts          # express middleware for validation
  - http/
    - routes.ts              # REST routes
    - errors.ts              # error helpers & mapping
  - ws/
    - io.ts                  # socket.io setup
    - handlers.ts            # event handlers & auth guards
  - state/
    - store.ts               # in-memory store
    - ttl.ts                 # TTL cleanup job
  - util/
    - prng.ts                # mulberry32 PRNG
    - concurrency.ts         # per-room spin guard
- certs/                     # dev only: self-signed certs (gitignored) + script
- test/
  - http.spec.ts
  - ws.spec.ts
  - determinism.spec.ts
- .env.example
- README.md
- docker-compose.yml
- Dockerfile
- tsconfig.json
```

---

## Data Model (in-memory for MVP)
```ts
type User = {
  id: string;           // socket-scoped id
  displayName: string;  // validated, 2..32 chars
  isAdmin: boolean;     // derived server-side
};

type Room = {
  id: string;                   // nanoid or uuid
  adminToken: string;           // random; never logged
  options: string[];            // unique, trimmed; max length enforced
  users: Record<string, User>;  // socket.id -> User
  removeOnSelect: boolean;      // default false; server-enforced
  lastActivity: number;         // epoch ms
  spinInProgress: boolean;      // guard to prevent overlap
};
```

---

## Validation & Constraints
- Use **Zod** for all payloads.
- **displayName**: 2..32 chars, trimmed; allow letters, numbers, spaces, `_-.` (no emojis).
- **options**: array length `1..MAX_OPTIONS` (see config), each option 1..64 chars, trimmed; deduplicate case‑insensitively.
- **roomId**: nanoid (default) or UUID v4; generated server-side unless stated otherwise.
- **adminToken**: random string; must be presented on privileged actions.
- **Max connections per room**: `MAX_USERS` (see config).

### Error Envelope (consistent everywhere)
HTTP & WS errors must use:
```json
{ "error": { "code": "STRING_CODE", "message": "human-readable" } }
```
**Status codes**: `400, 401, 403, 404, 409, 429, 500`.

**Canonical codes**:
- `ROOM_NOT_FOUND`
- `INVALID_TOKEN`
- `FORBIDDEN`
- `VALIDATION_FAILED`
- `CONFLICT_SPIN_IN_PROGRESS`
- `NO_OPTIONS`
- `RATE_LIMITED`
- `INTERNAL_ERROR`

---

## Deterministic Spin Spec (CRITICAL)
- Implement `mulberry32(seed: number): () => number` in `util/prng.ts`.
- Selection rule:
  ```ts
  const i = Math.floor(prng() * options.length);
  const selectedIndex = i; // 0-based
  const selectedValue = options[i];
  ```
- Seed is a **32-bit unsigned integer** provided by the client in `start_spin` event.
- If `options.length === 0`: return error `NO_OPTIONS` (400/WS error).
- If `removeOnSelect === true`: after sending the result, **server removes** the selected option from the room state.
- No time‑based randomness; result must be identical across runs for the same `(roomId, seed, options snapshot)`.

---

## REST API
### `POST /rooms`
Create a room.
- **Body** (`application/json`):
  ```ts
  { options?: string[]; removeOnSelect?: boolean }
  ```
- **200 OK**:
  ```ts
  { roomId: string, adminToken: string }
  ```
- Errors: `VALIDATION_FAILED` (400), `RATE_LIMITED` (429).
- Notes: `options` is optional and may be empty `[]`; the server only requires a non-empty list when starting a spin.

### `GET /healthz` and `GET /readyz`
- Return `{ status: "ok" }` with 200 when healthy/ready.

---

## WebSocket (Socket.IO) - Events & Contracts
All events names are **snake_case**. Server sends `state_update` after any state change.

### Client -> Server
- `join_room`
  ```ts
  { roomId: string, displayName: string, adminToken?: string }
  // If adminToken matches room, socket becomes admin (server-controlled).
  ```
  Errors: `ROOM_NOT_FOUND`, `VALIDATION_FAILED`, `FORBIDDEN` (too many users).

- `update_options` (admin only)
  ```ts
  { roomId: string, options: string[] }
  ```
  Errors: `INVALID_TOKEN`, `FORBIDDEN`, `VALIDATION_FAILED`.

- `set_remove_on_select` (admin only)
  ```ts
  { roomId: string, removeOnSelect: boolean }
  ```

- `start_spin` (admin only)
  ```ts
  { roomId: string, seed: number } // 0..2^32-1
  ```
  Behavior: if `spinInProgress` is true -> `CONFLICT_SPIN_IN_PROGRESS`.
  On success: server computes result (see Deterministic Spin Spec), emits `spin_result`, and (if enabled) mutates options.

- `request_state`
  ```ts
  { roomId: string }
  ```

### Server -> Clients (room broadcast unless stated)
- `user_joined` `{ user: User }`
- `user_left` `{ userId: string }`
- `state_update`
  ```ts
  {
    roomId: string;
    options: string[];
    users: User[]; // array of users currently connected to the room
    removeOnSelect: boolean;
    ts: number;
  }
  ```
- `spin_result`
  ```ts
  { seed: number, selectedIndex: number, selectedValue: string, ts: number }
  ```
- `error` (WS) uses the standard **error envelope**

**Ordering**: For joins/leaves/updates, emit `state_update` **then** the specific event (`user_joined`/`user_left`) to help clients reconcile.

---

## Presence & Lifecycle Rules
- **Admin binding**: A socket becomes admin **only after** successful `join_room` with a correct `adminToken`. Admin flag is server‑side; never trust client booleans.
- **Disconnects**: On socket disconnect, remove the user and broadcast `user_left`, then `state_update`.
- **Admin disconnect**: The room **persists** until TTL expiry. Rejoining with the same `adminToken` on any socket re‑grants admin.
- **Duplicate names**: Allow duplicates but append a disambiguator server‑side (e.g., `"Alice#2"`) in state only (original displayName preserved in a field).
- **Multiple sockets from same user**: Treat as independent users.
- **TTL cleanup**: Rooms expire after **1 hour** of inactivity. Refresh `lastActivity` on: `join_room`, `update_options`, `set_remove_on_select`, `start_spin`, and `request_state`. Cleanup job runs every 5 minutes and ejects users with a final `state_update` before deletion.

---

## Security, CORS, and Logging
- **HTTPS** by default if `CERT_PATH` and `KEY_PATH` exist; otherwise **only in development** start HTTP fallback.
- **CORS**: default `*` with allowed methods `GET,POST` and headers `Content-Type`.
- **Rate limiting**:  `POST /rooms` -> 10 requests / 5 minutes / IP; emit `RATE_LIMITED` (429) envelope.
- **Redaction**: Never log `adminToken` or raw payloads; mask secrets in structured logs.

---

## Concurrency Guard
- Use a per‑room mutex or boolean guard `spinInProgress`. Reject concurrent `start_spin` with `409` / `CONFLICT_SPIN_IN_PROGRESS` (WS error).

---

## Configuration (env)
Provide `.env.example` with these keys and defaults:
```
PORT=8443
NODE_ENV=development
CERT_PATH=./certs/localhost.crt
KEY_PATH=./certs/localhost.key
MAX_USERS=200
MAX_OPTIONS=200
ROOM_TTL_MS=3600000
CLEANUP_INTERVAL_MS=300000
RATE_LIMIT_WINDOW_MS=300000
RATE_LIMIT_MAX=10
```
`config.ts` must parse envs, coerce numbers, and export a frozen config object.

---

## Scripts (package.json)
- `dev`: nodemon `src/server.ts`
- `build`: `tsc -p tsconfig.json`
- `start`: `node dist/server.js`
- `test`: `vitest run`
- `gen:certs`: node script to generate self‑signed certs into `./certs` (dev only)

---

## Docker
- **Dockerfile**: multi‑stage (builder -> runner). The runner should run as non‑root.
- **docker-compose.yml**: map `./certs` as a volume; expose `8443`.
- Document how to provide certs in container, or to run HTTP only in development if certs absent.

---

## Client Snippets (for README)
Provide minimal **web** and **React Native** Socket.IO client examples showing:
- joining with `displayName`
- receiving `state_update` and `spin_result`
- starting a spin (admin only) with a seed
> Note RN may require extra steps to trust self‑signed certs; add a troubleshooting note.

---

## Tests - Acceptance & Negative Cases
### HTTP
- `POST /rooms` happy path returns `roomId` + `adminToken`
- Validation failures (bad options, too many options)
- Rate limit returns 429 with envelope

### WebSocket
- Join room (viewer), then join as admin -> presence events ordering
- `request_state` returns current state
- Admin `update_options` -> broadcast `state_update`, deduplication verified
- `start_spin` determinism: same seed/options -> same index/value
- `removeOnSelect` true -> option list shrinks accordingly
- Overlapping `start_spin` calls -> conflict error
- Disconnects emit `user_left` then `state_update`
- Invalid token paths (`INVALID_TOKEN`/`FORBIDDEN`)
- `NO_OPTIONS` when empty

Provide a `determinism.spec.ts` that seeds PRNG and asserts reproducibility.

---

## README Must Include
- Quickstart (dev): install, `npm run gen:certs`, `npm run dev`
- Env config
- API & WS event tables
- Docker usage
- Troubleshooting (self‑signed certs, RN notes)
- Security considerations (tokens, logging redaction)

---

## Non‑Goals (MVP)
- No database; in‑memory only
- No persistent auth or user accounts
- No clustering; single‑process server

---

## Delivery Checklist
- ✅ Compiles under Node 20, ESM
- ✅ All schemas and error envelopes implemented
- ✅ Deterministic PRNG (mulberry32) and concurrency guard
- ✅ Tests pass (`vitest run`)
- ✅ Docker build & run documented
- ✅ README complete
