import { AppError } from '../http/errors.js';

type AsyncTask<T> = () => Promise<T> | T;

/**
 * In-memory guard ensuring only one spin operation is running per room.
 *
 * Intended to complement the `spinInProgress` flag persisted on the room
 * object. This lock manager provides a fast optimistic lock that higher-level
 * handlers can use to reject concurrent `start_spin` calls before touching
 * shared state.
 */
class SpinLockManager {
  #locks = new Set<string>();

  /**
   * Attempts to acquire the lock for the given room. Throws if already held.
   */
  acquire(roomId: string): void {
    if (this.#locks.has(roomId)) {
      throw new AppError('CONFLICT_SPIN_IN_PROGRESS');
    }
    this.#locks.add(roomId);
  }

  /**
   * Releases the lock for the room if it is held.
   */
  release(roomId: string): void {
    this.#locks.delete(roomId);
  }

  /**
   * Runs a task with the lock held, releasing it regardless of outcome.
   */
  async runExclusive<T>(roomId: string, task: AsyncTask<T>): Promise<T> {
    this.acquire(roomId);
    try {
      return await task();
    } finally {
      this.release(roomId);
    }
  }

  /**
   * Indicates whether the room is currently locked.
   */
  isLocked(roomId: string): boolean {
    return this.#locks.has(roomId);
  }

  /**
   * Forcefully clears the lock (used when removing a room).
   */
  clear(roomId: string): void {
    this.#locks.delete(roomId);
  }
}

export const spinLockManager = new SpinLockManager();
