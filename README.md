# Spin Wheel Backend

A deterministic HTTPS backend that powers a collaborative spin-wheel experience for web and React Native clients. The service exposes a REST endpoint to create rooms and Socket.IO events for presence, option management, and synchronized spins.

## Table of Contents

1. [Prerequisites](#prerequisites)  
2. [Quickstart](#quickstart)  
3. [Environment Configuration](#environment-configuration)  
4. [Running in Development](#running-in-development)  
5. [Testing](#testing)  
6. [Docker Usage](#docker-usage)  
7. [API Reference](#api-reference)  
   - [REST](#rest)  
   - [Error Envelope](#error-envelope)  
   - [Socket.IO Events](#socketio-events)  
8. [Client Snippets](#client-snippets)  
   - [Web Example](#web-example)  
   - [React-Native Example](#react-native-example)  
9. [Troubleshooting](#troubleshooting)  
10. [Security Notes](#security-notes)

## Prerequisites

- Node.js 20.x  
- npm 10+  
- OpenSSL (for generating dev certificates)  
- Docker & Docker Compose (optional)

## Quickstart

```bash
# install dependencies
npm install

# generate self-signed certs (creates certs/localhost.crt & .key)
npm run gen:certs

# start the dev server (HTTPS by default when certs exist)
npm run dev
```

The development server listens on **https://localhost:8443** when certificates are available. If certs are missing it falls back to HTTP (development only).

## Environment Configuration

Copy `.env.example` to `.env` and adjust as needed.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8443` | HTTPS/HTTP port |
| `NODE_ENV` | `development` | Runtime mode |
| `CERT_PATH` | `./certs/localhost.crt` | Path to TLS certificate |
| `KEY_PATH` | `./certs/localhost.key` | Path to TLS key |
| `MAX_USERS` | `200` | Maximum simultaneous users per room |
| `MAX_OPTIONS` | `200` | Maximum options per room |
| `ROOM_TTL_MS` | `3600000` | Room inactivity timeout (1h) |
| `CLEANUP_INTERVAL_MS` | `300000` | TTL sweep cadence (5m) |
| `RATE_LIMIT_WINDOW_MS` | `300000` | Rate-limit window for REST (5m) |
| `RATE_LIMIT_MAX` | `10` | `POST /rooms` limit per window |

## Running in Development

```bash
npm run dev
```

Nodemon watches `src/` and restarts the HTTPS server using the TypeScript loader. Logs are emitted as JSON for easy parsing.

## Testing

```bash
# run all unit & integration suites
npm test

# type-check & emit JS
npm run build
```

Vitest coverage includes validation schemas, store behaviour, deterministic PRNG, REST, and Socket.IO scenarios.

## Docker Usage

```bash
docker compose up --build
```

The compose stack mounts `./certs` into the container at `/app/certs` so locally generated certificates are reused. The service exposes `https://localhost:8443`.

## API Reference

### REST

#### `POST /rooms`

Creates a room and returns the admin credentials.

**Request body**
```json
{
  "options": ["Red", "Blue"],
  "removeOnSelect": true
}
```
All properties optional. Defaults to an empty options list and `removeOnSelect = false`.

**Success (200)**
```json
{
  "roomId": "a2c1b824-...",
  "adminToken": "eeac07d3-..."
}
```

**Errors**
- `400 VALIDATION_FAILED` – invalid payload (e.g., empty `options`)
- `429 RATE_LIMITED` – exceeded the configured creation limit

### Error Envelope

Both HTTP and WS responses use:

```json
{
  "error": {
    "code": "STRING_CODE",
    "message": "human readable message"
  }
}
```

Canonical codes: `ROOM_NOT_FOUND`, `INVALID_TOKEN`, `FORBIDDEN`, `VALIDATION_FAILED`, `CONFLICT_SPIN_IN_PROGRESS`, `NO_OPTIONS`, `RATE_LIMITED`, `INTERNAL_ERROR`.

### Socket.IO Events

All event names use `snake_case`. Clients connect to the same origin as the REST API.

#### Client → Server

| Event | Payload | Description |
| --- | --- | --- |
| `join_room` | `{ roomId, displayName, adminToken? }` | Join a room. Supply `adminToken` to become admin. |
| `request_state` | `{ roomId }` | Request the latest snapshot. |
| `update_options` | `{ roomId, options }` | (Admin) Replace the option list. |
| `set_remove_on_select` | `{ roomId, removeOnSelect }` | (Admin) Toggle automatic option removal after spins. |
| `start_spin` | `{ roomId, seed }` | (Admin) Trigger deterministic spin. |

#### Server → Clients

| Event | Payload |
| --- | --- |
| `user_joined` | `{ user: { id, displayName, isAdmin } }` |
| `user_left` | `{ userId }` |
| `state_update` | `{ roomId, options, users, removeOnSelect, ts }` |
| `spin_started` | `{ seed, ts }` |
| `spin_result` | `{ seed, selectedIndex, selectedValue, ts }` |
| `error` | Error envelope |

**Ordering guarantees**
- Joins/leaves emit `user_joined` or `user_left` followed immediately by `state_update`.
- Spins emit `spin_started` followed by `spin_result` (and `state_update` when `removeOnSelect` is true).

## Client Snippets

### Web Example

```javascript
import { io } from 'socket.io-client';

const socket = io('https://localhost:8443', {
  transports: ['websocket'],
  withCredentials: true
});

socket.on('connect', () => {
  socket.emit('join_room', {
    roomId: 'ROOM_ID',
    displayName: 'Viewer Bob'
  });
});

socket.on('state_update', (state) => {
  console.log('options:', state.options);
});

socket.on('spin_result', (result) => {
  console.log('winner:', result.selectedValue);
});
```

### React-Native Example

```javascript
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { io } from 'socket.io-client';

const url = Platform.select({
  ios: 'https://localhost:8443',
  android: 'https://10.0.2.2:8443'
});

export function useSpinSocket(roomId, displayName) {
  const socketRef = useRef();

  useEffect(() => {
    const socket = io(url, { transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_room', { roomId, displayName });
    });

    return () => {
      socket.disconnect();
    };
  }, [roomId, displayName]);

  return socketRef;
}
```

> **iOS trust note:** open *Settings → General → About → Certificate Trust Settings* and enable full trust for `localhost`. On Android emulators use `10.0.2.2`.

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| `self signed certificate` errors | Trust the generated cert or remove it to run HTTP in development. |
| `CONFLICT_SPIN_IN_PROGRESS` | Another spin is already running; wait for `spin_result`. |
| Frequent `RATE_LIMITED` | Adjust `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` in `.env`. |
| Socket connection refused | Ensure certs are trusted and you are using `https://` in the client. |

## Security Notes

- Treat `adminToken` values as secrets—only admins should possess them.
- In production, always provide valid TLS certificates; the server refuses to run without them when `NODE_ENV=production`.
- Logging automatically redacts sensitive keys (`adminToken`, generic `token`, `password`, etc.), but avoid logging raw request bodies.
- Rate limiting protects room creation and Socket.IO handshakes from abuse; tune env variables for your deployment scale.
