# Spin Wheel Backend — Implementation Tasks

This task list maps directly to the **Rewritten Prompt** and is intended for import into an issue tracker or to be used as a project execution checklist.

---

## 0. Project Bootstrap

**Title:** Initialize repository & tooling  
**Labels:** setup, infra — **Complexity:** S — **Depends on:** none

**Subtasks**

- [x] Initialize repo (`npm init -y`) and enable **ESM**.
- [x] Add deps/dev-deps (express, socket.io, zod, dotenv, express-rate-limit, vitest, supertest, socket.io-client, types/node, eslint, prettier, nodemon, nanoid).
- [x] Create base folders: `src/{types,validation,http,ws,state,util}`, `test`, `certs` (gitignored).
- [x] Add `tsconfig.json` (NodeNext + strict), `.eslintrc`, `.prettierrc`, `.gitignore`.
- [x] Add `package.json` scripts: `dev`, `build`, `start`, `test`, `gen:certs`.
- [x] Add `.env.example` from spec.

**Acceptance Criteria**

- [x] `npm run build` compiles; `npm run dev` starts empty server without runtime errors.

---

## 1. Configuration Layer

**Title:** Implement config loader  
**Labels:** config — **Complexity:** S — **Depends on:** 0

**Subtasks**

- [x] `src/config.ts`: read envs, coerce numbers, provide defaults per spec, freeze object.
- [x] Validate environment (e.g., PORT, limits) with Zod; throw on invalid.

**Acceptance Criteria**

- [ ] Importing `config` anywhere yields typed, immutable config.
- [ ] Invalid envs cause a clear startup error.

---

## 2. Logging & Redaction

**Title:** Minimal logger with secret redaction  
**Labels:** logging, security — **Complexity:** S — **Depends on:** 1

**Subtasks**

- [x] `src/logger.ts`: wrapper that redacts `adminToken` & secrets from messages.
- [x] Info/warn/error helpers; structured output.

**Acceptance Criteria**

- [ ] No log line prints raw `adminToken` or request bodies.

---

## 3. Domain Types

**Title:** Define domain and API types  
**Labels:** types — **Complexity:** S — **Depends on:** 0

**Subtasks**

- [x] `src/types/domain.ts`: `User`, `Room` (as spec), shared literals for error codes.
- [x] `src/types/api.ts`: HTTP/WS payload/response types.

**Acceptance Criteria**

- [x] Types compile and are reused across handlers/tests.

---

## 4. Zod Schemas & Validation Middleware

**Title:** Request validation layer  
**Labels:** validation — **Complexity:** M — **Depends on:** 3

**Subtasks**

- [x] `src/validation/schemas.ts`: Zod for all payloads (`displayName`, `options`, `seed`, etc.).
- [x] `src/validation/middleware.ts`: Express middleware to parse & validate bodies.
- [x] Shared helper to build error envelope `{ error: { code, message } }`.

**Acceptance Criteria**

- [ ] Invalid payloads return `400` with `VALIDATION_FAILED` envelope.

---

## 5. Error Mapping & Envelopes

**Title:** Centralized error handling (HTTP & WS)  
**Labels:** errors — **Complexity:** S — **Depends on:** 4

**Subtasks**

- [x] `src/http/errors.ts`: map app errors → `{status, code, message}`.
- [x] WS error helper (`emitWsError(socket, code, message)`).

**Acceptance Criteria**

- [ ] All error paths return the canonical envelope & status codes.

---

## 6. In-memory Store & TTL

**Title:** Room store with TTL cleanup  
**Labels:** state, lifecycle — **Complexity:** M — **Depends on:** 3,1

**Subtasks**

- [x] `src/state/store.ts`: CRUD for rooms/users; dedup options (ci-insensitive).
- [x] Track `lastActivity`, `spinInProgress`, `removeOnSelect`.
- [x] `src/state/ttl.ts`: interval job (5m) to expire inactive rooms (1h).
- [x] On cleanup: broadcast final `state_update` then delete.

**Acceptance Criteria**

- [ ] Unit tests prove TTL refresh on specified events and cleanup behavior.

---

## 7. PRNG & Deterministic Selection

**Title:** Implement `mulberry32` and selection rule  
**Labels:** determinism — **Complexity:** S — **Depends on:** 3

**Subtasks**

- [x] `src/util/prng.ts`: `mulberry32(seed)` returning `() => number`.
- [x] Pure function `selectBySeed(options, seed)` → `{ index, value }`.

**Acceptance Criteria**

- [ ] Given same `options` and `seed`, output is stable across runs.

---

## 8. Concurrency Guard

**Title:** Per-room spin guard  
**Labels:** concurrency — **Complexity:** S — **Depends on:** 6

**Subtasks**

- [x] `src/util/concurrency.ts` or boolean `spinInProgress` ops with try/finally.
- [x] Reject overlapping spins with `CONFLICT_SPIN_IN_PROGRESS`.

**Acceptance Criteria**

- [ ] Concurrent `start_spin` calls → exactly one succeeds; others get 409/WS error.

---

## 9. HTTPS / HTTP Bootstrap

**Title:** Server entry & TLS handling  
**Labels:** server, security — **Complexity:** M — **Depends on:** 1,2

**Subtasks**

- [x] `src/server.ts`: load certs if present → HTTPS; otherwise HTTP **only in dev**.
- [x] Wire Express app and Socket.IO server.
- [x] CORS `*` with `GET,POST` and `Content-Type` only.

**Acceptance Criteria**

- [ ] Server starts HTTPS when certs exist; otherwise dev HTTP with clear log.

---

## 10. REST: `POST /rooms`, Health

**Title:** Minimal REST API  
**Labels:** http — **Complexity:** S — **Depends on:** 4,5,6,9

**Subtasks**

- [x] `src/http/routes.ts`: `POST /rooms` create room (`options?`, `removeOnSelect?`).
- [x] `GET /healthz`, `GET /readyz`.
- [x] Rate-limit `POST /rooms` (10 req / 5m / IP) → `RATE_LIMITED` envelope.

**Acceptance Criteria**

- [ ] Happy path returns `{ roomId, adminToken }`.
- [ ] Invalid bodies & rate-limits return correct envelopes.

---

## 11. Socket.IO Setup

**Title:** Socket.IO server integration  
**Labels:** ws — **Complexity:** M — **Depends on:** 6,7,8,9

**Subtasks**

- [x] `src/ws/io.ts`: initialize IO, namespaces/rooms by `roomId`.
- [x] `src/ws/handlers.ts`: register event handlers (below).

**Acceptance Criteria**

- [ ] IO lifecycle hooks wired; unit/integration tests can connect.

---

## 12. WS: `join_room` & Presence

**Title:** Implement join & presence events  
**Labels:** ws, presence — **Complexity:** M — **Depends on:** 11,4,5,6

**Subtasks**

- [x] Validate payload (`roomId`, `displayName`, optional `adminToken`).
- [x] Admin binding: mark socket as admin if token matches; never trust client flags.
- [x] Add user to store; emit `user_joined` then `state_update`.
- [x] On disconnect: emit `user_left` then `state_update`.
- [x] Duplicate names → add disambiguator in state (`Alice#2`).

**Acceptance Criteria**

- [x] Order of events strictly: specific event → `state_update`.

---

## 13. WS: `request_state`

**Title:** Implement on-demand state fetch  
**Labels:** ws — **Complexity:** S — **Depends on:** 12

**Subtasks**

- [x] Validate payload; refresh `lastActivity`.
- [x] Emit current room snapshot with `ts`.

**Acceptance Criteria**

- [ ] Calling returns accurate, current state.

---

## 14. WS: `update_options` (admin)

**Title:** Update options list  
**Labels:** ws, admin — **Complexity:** M — **Depends on:** 12

**Subtasks**

- [x] Validate payload; admin check; dedup & trim; enforce `MAX_OPTIONS`.
- [x] Update store; broadcast `state_update`.

**Acceptance Criteria**

- [ ] Non-admin → `INVALID_TOKEN`/`FORBIDDEN`. Options updated & deduped.

---

## 15. WS: `set_remove_on_select` (admin)

**Title:** Toggle removal behavior  
**Labels:** ws, admin — **Complexity:** S — **Depends on:** 12

**Subtasks**

- [x] Validate payload; admin check; set flag; broadcast `state_update`.

**Acceptance Criteria**

- [ ] Flag persists in state and appears in `state_update`.

---

## 16. WS: `start_spin` (admin, deterministic)

**Title:** Deterministic spin execution  
**Labels:** ws, determinism — **Complexity:** M — **Depends on:** 12,7,8

**Subtasks**

- [x] Validate payload; admin check; enforce guard; ensure `options.length > 0`.
- [x] Compute `{ index, value }` via PRNG; emit `spin_result` with `seed`, `index`, `value`, `ts`.
- [x] If `removeOnSelect`, mutate options and emit a follow-up `state_update`.

**Acceptance Criteria**

- [ ] Same seed/options snapshot → same `selectedIndex/value`.
- [ ] Concurrent calls → only first succeeds; others get conflict error.

---

## 17. Rate Limiting & Security Hardenings

**Title:** Apply rate limits & headers  
**Labels:** security — **Complexity:** S — **Depends on:** 10,11

**Subtasks**

- [ ] Confirm `POST /rooms` rate limit works.
- [ ] Consider connection-rate limiting (per IP) for Socket.IO if feasible.
- [ ] Add minimal security headers (e.g., `x-powered-by` removal).

**Acceptance Criteria**

- [ ] Abuse attempts are throttled; no regressions.

---

## 18. Self-Signed Cert Generation Script

**Title:** `gen:certs` script  
**Labels:** devx — **Complexity:** S — **Depends on:** 9

**Subtasks**

- [x] Node or shell script to generate PEM key/cert to `./certs`.
- [x] Document usage & trust steps (incl. RN note) in README.

**Acceptance Criteria**

- [x] `npm run gen:certs` outputs files where server expects them.

---

## 19. Unit Tests

**Title:** Unit tests: validation, PRNG, store  
**Labels:** testing — **Complexity:** M — **Depends on:** 4,6,7

**Subtasks**

- [x] Schemas: valid/invalid cases.
- [x] PRNG determinism & boundaries.
- [x] Store: TTL refresh/expiry; dedup behavior.

**Acceptance Criteria**

- [x] All unit tests pass; coverage includes edge errors.

---

## 20. Integration Tests (HTTP)

**Title:** HTTP integration tests  
**Labels:** testing — **Complexity:** M — **Depends on:** 10

**Subtasks**

- [x] `POST /rooms` happy path & validation failures.
- [x] Rate limit path returns `429` with `RATE_LIMITED`.

**Acceptance Criteria**

- [x] Supertest suite green; envelopes match spec.

---

## 21. Integration Tests (WebSocket)

**Title:** WS integration tests  
**Labels:** testing — **Complexity:** L — **Depends on:** 12–16

**Subtasks**

- [x] Join viewer then admin; verify event ordering.
- [x] `request_state` echo.
- [x] `update_options` updates + dedup.
- [x] `start_spin` determinism; conflict path.
- [x] `removeOnSelect` behavior.
- [x] Disconnect emits `user_left` then `state_update`.
- [x] Invalid tokens & `NO_OPTIONS` path.

**Acceptance Criteria**

- [x] All tests pass; flake-free with timeouts handled.

---

## 22. Determinism Spec

**Title:** Dedicated determinism test  
**Labels:** testing, determinism — **Complexity:** S — **Depends on:** 7,16

**Subtasks**

- [x] `test/determinism.spec.ts` comparing multiple seeds/options snapshots.

**Acceptance Criteria**

- [x] Reproducible results across runs/CI.

---

## 23. Dockerization

**Title:** Dockerfile & docker-compose  
**Labels:** docker, infra — **Complexity:** M — **Depends on:** 9,1

**Subtasks**

- [x] Multi-stage Dockerfile (builder → dist; runner non-root).
- [x] `docker-compose.yml` exposing `8443`, mounting `./certs`.
- [x] Document running with/without certs.

**Acceptance Criteria**

- [x] `docker compose up` boots the service; README covers steps.

---

## 24. README & Client Snippets

**Title:** Developer docs & examples  
**Labels:** docs — **Complexity:** M — **Depends on:** 10–16,18

**Subtasks**

- [x] Quickstart (dev): `gen:certs`, `dev`.
- [x] Env table; API & WS event tables.
- [x] Web + React Native Socket.IO client snippets.
- [x] Troubleshooting (self-signed certs, RN trust).
- [x] Security notes (tokens, redaction).

**Acceptance Criteria**

- [ ] New dev can run, connect, and spin within minutes.

---

## 25. CI (Optional but Recommended)

**Title:** Add basic CI workflow  
**Labels:** ci — **Complexity:** S — **Depends on:** 19–22

**Subtasks**

- [x] GitHub Actions: Node 20, cache, `npm ci`, `npm run build`, `npm test`.

**Acceptance Criteria**

- [ ] PRs run tests automatically; fail on lint/test errors.

---

## 26. Release Checklist

**Title:** Final verification & polish  
**Labels:** release — **Complexity:** S — **Depends on:** all

**Subtasks**

- [ ] Verify all acceptance criteria met.
- [ ] Manual exploratory test: multiple clients, admin toggle, conflict path.
- [ ] Tag v0.1.0, create release notes.

**Acceptance Criteria**

- [ ] Working MVP per spec; tagged release published.

---

## Dependency Graph (high level)

- **0 → 1,3 → 4 → 5 → 10**
- **6 (store/ttl)** → **12–16 (WS)**
- **7 (PRNG)** → **16,22**
- **8 (guard)** → **16**
- **9 (server)** → **10,11**
- **19–22 (tests)** after corresponding features
- **23 (docker)** after server functional
- **24 (docs)** near the end
