import type { Server as SocketServer } from 'socket.io';

import { config } from '../config.js';
import { logger } from '../logger.js';
import type { RoomSnapshot } from '../types/domain.js';
import type { StateUpdatePayload } from '../types/api.js';
import { roomStore } from './store.js';

/**
 * Periodically scans for inactive rooms and tears them down.
 *
 * Emits a final `state_update` and `room_closed` event before removing the room
 * from the in-memory store to give connected clients a chance to reconcile.
 */
export class RoomTtlManager {
  #timer: NodeJS.Timeout | null = null;
  #io: SocketServer;

  /**
   * @param io - Socket.IO server used to notify connected clients of closures.
   */
  constructor(io: SocketServer) {
    this.#io = io;
  }

  /**
   * Starts the recurring cleanup timer. Subsequent calls are a no-op.
   */
  start(): void {
    if (this.#timer) {
      return;
    }

    this.#timer = setInterval(() => {
      void this.#cleanup();
    }, config.ttl.cleanupIntervalMs).unref();
  }

  /**
   * Stops the cleanup timer if it is running.
   */
  stop(): void {
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  /**
   * Inspects all rooms and closes those past the TTL threshold.
   * Returns a resolved promise to keep the interval callback async-friendly.
   */
  #cleanup(): Promise<void> {
    const threshold = Date.now() - config.ttl.roomTtlMs;
    const expired = roomStore.listRooms().filter((room) => room.lastActivity < threshold);

    expired.forEach((room) => {
      const snapshot: RoomSnapshot = roomStore.getSnapshot(room.id);
      const payload: StateUpdatePayload = snapshot;
      this.#io.to(room.id).emit('state_update', payload);
      this.#io.to(room.id).emit('room_closed');
      roomStore.deleteRoom(room.id);
      logger.info('Room expired due to inactivity.', { roomId: room.id });
    });

    return Promise.resolve();
  }
}
