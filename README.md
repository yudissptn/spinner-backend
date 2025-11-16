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
11. [Deployment (Render)](#deployment-render)  
12. [Licensing & Certificates](#licensing--certificates)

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
| `ALLOW_INSECURE_HTTP` | `false` | Set to `true` **only** when TLS is terminated by a trusted proxy (e.g., Render) and the Node process should listen on HTTP. |
| `TRUST_PROXY` | *(empty)* | Value passed to Express [`app.set('trust proxy', value)`](https://expressjs.com/en/guide/behind-proxies.html). Leave blank for local dev. Set to `true`, `1`, or a specific subnet when running behind Render/NGINX/Cloudflare so rate limiting uses the original IP. |
| `MAX_USERS` | `200` | Maximum simultaneous users per room |
| `MAX_OPTIONS` | `200` | Maximum options per room |
| `ROOM_TTL_MS` | `3600000` | Room inactivity timeout (1h) |
| `CLEANUP_INTERVAL_MS` | `300000` | TTL sweep cadence (5m) |
| `RATE_LIMIT_WINDOW_MS` | `300000` | Rate-limit window for REST (5m) |
| `RATE_LIMIT_MAX` | `10` | `POST /rooms` limit per window |

When `ALLOW_INSECURE_HTTP=true` and `TRUST_PROXY` is left blank, the server automatically enables `trust proxy` to keep rate limiting accurate.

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

> **When to use Docker vs. npm start:** `npm run start` launches the compiled Node server directly, which is what platforms like Render expect when they manage the runtime for you. `docker compose up` is the alternative when you want to package the backend plus its dependencies into a container (e.g., local parity testing, ECS, Kubernetes). Both paths run the same code; pick the one that matches your hosting environment.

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

- Treat `adminToken` values as secrets-only admins should possess them.
- In production, always provide valid TLS certificates; the server refuses to run without them when `NODE_ENV=production` unless you explicitly opt into `ALLOW_INSECURE_HTTP=true` behind a trusted proxy.
- Logging automatically redacts sensitive keys (`adminToken`, generic `token`, `password`, etc.), but avoid logging raw request bodies.
- Rate limiting protects room creation and Socket.IO handshakes from abuse; tune env variables for your deployment scale.

## Deployment (Render)

Render is a convenient way to host the HTTPS backend because it can watch your Git repository and rebuild the service automatically. At a minimum you need a Render account, a GitHub/GitLab repo that contains this backend, and a CA-trusted certificate/key pair (see [Licensing & Certificates](#licensing--certificates)).

1. **Create the service**
   - Click **New ➜ Web Service** in the Render dashboard.
   - Connect the repository, choose the `spinner-backend` directory, and pick the `main` branch (or whichever branch you deploy from).
   - Runtime: `Node 20` or **Docker** (the included Dockerfile works without modification).
2. **Configure the build**  
   - Build command: `npm install && npm run build` (or `npm ci && npm run build` for reproducible installs).  
   - Start command: `npm run start`. Render runs your Node process directly, so the entrypoint should invoke the compiled server (`dist/server.js`). Docker is optional on Render—use `docker compose up` only when you deploy the container yourself.
3. **Set environment variables**
   - `NODE_ENV=production`
   - `ALLOW_INSECURE_HTTP=true` (only if Render handles TLS termination; otherwise keep HTTPS certs configured)
   - `TRUST_PROXY=true` (or another value accepted by Express) so rate limiting uses the client IP that Render forwards.
   - `CERT_PATH=/etc/ssl/render/server.crt` and `KEY_PATH=/etc/ssl/render/server.key` when you supply your own certificate.
   - Copy any overrides from `.env.example` (limits, TTLs, etc.) as Render environment variables.
4. **Add the certificate/key as a Secret File (optional)**  
   - Needed only when you terminate TLS inside Node. Settings ➜ Secret Files ➜ **Add Secret File** and paste the PEM-encoded certificate and key, e.g. `/etc/ssl/render/server.crt` and `/etc/ssl/render/server.key`.
   - Redeploy so that the file is mounted before the server boots.
5. **DNS & custom domains (optional)**  
   - Attach your domain in **Settings ➜ Custom Domains**. Render will provision HTTPS for that hostname and point it at your web service. You can rely on Render TLS + `ALLOW_INSECURE_HTTP=true`, or continue supplying your own certificate for end-to-end HTTPS.

After the deploy finishes, the Render dashboard exposes a public URL such as `https://spinner-api.onrender.com`. Socket.IO clients should point to that HTTPS origin.

## Licensing & Certificates

The backend enforces TLS in production. The "license" in this context is a trusted X.509 certificate + private key pair issued to the hostname you serve. Without it, room creation fails because browsers block the untrusted HTTPS connection.

### Getting a trusted certificate

1. Purchase or register a domain (e.g., `spin.example.com`).
2. Use a Certificate Authority such as Let's Encrypt, ZeroSSL, or a commercial CA to issue the certificate. Example with Let's Encrypt DNS challenge:
   ```bash
   # Install certbot once locally
   pip install certbot
   # Generate a private key and CSR automatically
   certbot certonly --manual --preferred-challenges dns -d spin.example.com
   ```
   Certbot will prompt you to create a temporary DNS TXT record; after validation it writes `fullchain.pem` (certificate) and `privkey.pem` (key) to `/etc/letsencrypt/live/spin.example.com/`.
3. Copy the issued files to a safe location, rename them if desired (e.g., `server.crt` and `server.key`), and never commit them to Git.
4. Upload them to Render as Secret Files or provide them through a mounted volume so the backend can read the paths referenced by `CERT_PATH` and `KEY_PATH`.
5. Repeat the process before the certificate expires (Let's Encrypt certificates are valid for 90 days). Automate renewal with a scheduled job plus Render's Deploy Hooks if needed.

If you rely on Render-managed TLS for a custom domain, you still need a certificate/key pair for the Node server because it insists on HTTPS in production. You can reuse the same Let's Encrypt files used with Render or obtain a certificate from your organization's PKI. Once the files exist on disk, `npm run start` will boot the HTTPS server without warning dialogs.
