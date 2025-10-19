import http from 'node:http';
import { AddressInfo } from 'node:net';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { io as createClient, Socket } from 'socket.io-client';

import { createHttpApp } from '../src/http/app.js';
import { createSocketServer } from '../src/ws/io.js';
import { RoomTtlManager } from '../src/state/ttl.js';
import { roomStore } from '../src/state/store.js';
import { selectBySeed } from '../src/util/prng.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const connectClient = (url: string): Promise<Socket> =>
  new Promise((resolve, reject) => {
    const socket = createClient(url, {
      transports: ['websocket'],
      forceNew: true
    });
    const timeout = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Timed out connecting socket'));
    }, 3000);
    socket.on('connect', () => {
      clearTimeout(timeout);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

const waitForEvent = <T>(socket: Socket, event: string, action?: () => void): Promise<T> =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 3000);
    const handler = (payload: T) => {
      clearTimeout(timeout);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
    action?.();
  });

const waitForSequence = (socket: Socket, events: string[], action?: () => void) =>
  new Promise<string[]>((resolve, reject) => {
    const observed: string[] = [];
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for sequence ${events.join(', ')}`));
    }, 3000);

    const handlers = events.map((event) => () => {
      observed.push(event);
      if (observed.length === events.length) {
        cleanup();
        resolve(observed);
      }
    });

    const cleanup = () => {
      clearTimeout(timeout);
      events.forEach((event, idx) => socket.off(event, handlers[idx]));
    };

    events.forEach((event, idx) => socket.on(event, handlers[idx]));
    action?.();
  });

const disconnectClient = (socket: Socket): Promise<void> =>
  new Promise((resolve) => {
    if (!socket.connected) {
      resolve();
      return;
    }
    socket.once('disconnect', () => resolve());
    socket.disconnect();
  });

const startTestServer = async () => {
  const app = createHttpApp();
  const server = http.createServer(app);
  const io = createSocketServer(server);
  const ttlManager = new RoomTtlManager(io);
  ttlManager.start();

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;

  const close = async () => {
    ttlManager.stop();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return { url, close };
};

const createRoom = async (baseUrl: string, body: Record<string, unknown> = {}) => {
  const response = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`Failed to create room: ${response.status}`);
  }
  return response.json() as Promise<{ roomId: string; adminToken: string }>;
};

describe(
  'WebSocket integration',
  () => {
  let baseUrl: string;
  let closeServer: () => Promise<void>;

  beforeEach(async () => {
    roomStore.reset();
    const { url, close } = await startTestServer();
    baseUrl = url;
    closeServer = close;
  });

  afterEach(async () => {
    await closeServer();
    roomStore.reset();
  });

  it('emits user_joined then state_update when a viewer joins', async () => {
    const { roomId } = await createRoom(baseUrl);
    const viewer = await connectClient(baseUrl);

    const sequence = await waitForSequence(
      viewer,
      ['user_joined', 'state_update'],
      () => {
        viewer.emit('join_room', { roomId, displayName: 'Viewer' });
      }
    );

    expect(sequence).toEqual(['user_joined', 'state_update']);

    await disconnectClient(viewer);
  });

  it('allows admin join and broadcasts presence to viewers', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl);
    const viewer = await connectClient(baseUrl);
    const admin = await connectClient(baseUrl);

    await waitForSequence(viewer, ['user_joined', 'state_update'], () => {
      viewer.emit('join_room', { roomId, displayName: 'Viewer' });
    });

    const viewerEvents = waitForSequence(viewer, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    const adminEvents = waitForSequence(admin, ['user_joined', 'state_update'], () => {
      /* already emitted join in viewerEvents step */
    });

    const [viewerOrder, adminOrder] = await Promise.all([viewerEvents, adminEvents]);

    expect(viewerOrder).toEqual(['user_joined', 'state_update']);
    expect(adminOrder).toEqual(['user_joined', 'state_update']);

    await disconnectClient(viewer);
    await disconnectClient(admin);
  });

  it('returns current state when request_state is issued', async () => {
    const { roomId } = await createRoom(baseUrl, { options: ['A'] });
    const viewer = await connectClient(baseUrl);
    await waitForSequence(viewer, ['user_joined', 'state_update'], () => {
      viewer.emit('join_room', { roomId, displayName: 'Viewer' });
    });

    const snapshot = await waitForEvent(viewer, 'state_update', () => {
      viewer.emit('request_state', { roomId });
    });

    expect(snapshot).toMatchObject({
      roomId,
      options: ['A'],
      users: expect.any(Array)
    });

    await disconnectClient(viewer);
  });

  it('updates options and trims whitespace', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl, { options: ['First'] });
    const admin = await connectClient(baseUrl);
    await waitForSequence(admin, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    const stateUpdate = (await waitForEvent(admin, 'state_update', () => {
      admin.emit('update_options', { roomId, options: ['  Option ', 'New Value  '] });
    })) as { options: string[] };

    expect(stateUpdate.options).toEqual(['Option', 'New Value']);

    await disconnectClient(admin);
  });

  it('toggles removeOnSelect via admin command', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl);
    const admin = await connectClient(baseUrl);
    await waitForSequence(admin, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    const snapshot = (await waitForEvent(admin, 'state_update', () => {
      admin.emit('set_remove_on_select', { roomId, removeOnSelect: true });
    })) as { removeOnSelect: boolean };

    expect(snapshot.removeOnSelect).toBe(true);

    await disconnectClient(admin);
  });

  it('runs deterministic spin and removes option when configured', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl, {
      options: ['Red', 'Blue', 'Green'],
      removeOnSelect: true
    });
    const viewer = await connectClient(baseUrl);
    const admin = await connectClient(baseUrl);

    await waitForSequence(viewer, ['user_joined', 'state_update'], () => {
      viewer.emit('join_room', { roomId, displayName: 'Viewer' });
    });

    await waitForSequence(admin, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    const expected = selectBySeed(['Red', 'Blue', 'Green'], 123);

    const spinStartedPromise = waitForEvent(admin, 'spin_started') as Promise<{ seed: number }>;
    const spinResultPromise = waitForEvent(
      admin,
      'spin_result'
    ) as Promise<{ seed: number; selectedIndex: number; selectedValue: string }>;
    const stateUpdatePromise = waitForEvent(admin, 'state_update') as Promise<{ options: string[] }>;

    admin.emit('start_spin', { roomId, seed: 123 });

    const [spinStarted, spinResult] = await Promise.all([spinStartedPromise, spinResultPromise]);

    expect(spinResult).toMatchObject({
      seed: 123,
      selectedIndex: expected.index,
      selectedValue: expected.value
    });
    expect(spinStarted.seed).toBe(123);

    const stateUpdate = await stateUpdatePromise;
    expect(stateUpdate.options).not.toContain(spinResult.selectedValue);

    await Promise.all([disconnectClient(viewer), disconnectClient(admin)]);
  });

  it('rejects concurrent spins with conflict error', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl, { options: ['A', 'B'] });
    const admin = await connectClient(baseUrl);
    await waitForSequence(admin, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    // Simulate an ongoing spin by acquiring the guard directly.
    roomStore.startSpin(roomId);

    const errorEnvelope = await waitForEvent(admin, 'error', () => {
      admin.emit('start_spin', { roomId, seed: 1 });
    });

    expect(errorEnvelope).toEqual({
      error: {
        code: 'CONFLICT_SPIN_IN_PROGRESS',
        message: expect.any(String)
      }
    });

    roomStore.cancelSpin(roomId);
    await disconnectClient(admin);
  });

  it('emits error for invalid admin token', async () => {
    const { roomId } = await createRoom(baseUrl);
    const admin = await connectClient(baseUrl);

    const envelope = await waitForEvent(admin, 'error', () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken: 'wrong-token' });
    });

    expect(envelope).toEqual({
      error: {
        code: 'INVALID_TOKEN',
        message: expect.any(String)
      }
    });

    await disconnectClient(admin);
  });

  it('rejects spins when no options exist', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl);
    const admin = await connectClient(baseUrl);
    await waitForSequence(admin, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    const envelope = await waitForEvent(admin, 'error', () => {
      admin.emit('start_spin', { roomId, seed: 99 });
    });

    expect(envelope).toEqual({
      error: {
        code: 'NO_OPTIONS',
        message: expect.any(String)
      }
    });

    await disconnectClient(admin);
  });

  it('emits user_left followed by state_update on disconnect', async () => {
    const { roomId, adminToken } = await createRoom(baseUrl);
    const viewer = await connectClient(baseUrl);
    const admin = await connectClient(baseUrl);

    await waitForSequence(viewer, ['user_joined', 'state_update'], () => {
      viewer.emit('join_room', { roomId, displayName: 'Viewer' });
    });

    await waitForSequence(admin, ['user_joined', 'state_update'], () => {
      admin.emit('join_room', { roomId, displayName: 'Admin', adminToken });
    });

    const sequencePromise = waitForSequence(viewer, ['user_left', 'state_update'], () => {
      admin.disconnect();
    });

    const sequence = await sequencePromise;
    expect(sequence).toEqual(['user_left', 'state_update']);

    await wait(50);
    await disconnectClient(viewer);
  });
  },
  { timeout: 10000 }
);
