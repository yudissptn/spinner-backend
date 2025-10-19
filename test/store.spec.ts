import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { RoomStore } from '../src/state/store.js';
import { AppError } from '../src/http/errors.js';

describe('RoomStore', () => {
  let store: RoomStore;

  // Reset the store and freeze time before each test so we can assert on timestamps deterministically.
  beforeEach(() => {
    store = new RoomStore();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
  });

  // Restore the real timer implementation after each test to avoid leaking fakes across suites.
  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates rooms with normalized options and flags', () => {
    const room = store.createRoom({
      options: ['  Option A', 'option a', 'Option B '],
      removeOnSelect: true
    });

    expect(room.options).toStrictEqual(['Option A', 'Option B']);
    expect(room.removeOnSelect).toBe(true);
  });

  it('disambiguates duplicate display names', () => {
    const room = store.createRoom();
    store.addUser({
      roomId: room.id,
      userId: 'socket-a',
      displayName: 'Alice',
      isAdmin: false
    });

    const user = store.addUser({
      roomId: room.id,
      userId: 'socket-b',
      displayName: 'Alice',
      isAdmin: false
    });

    expect(user.displayName).toBe('Alice#2');
  });

  it('prevents over capacity rooms', () => {
    const room = store.createRoom();
    for (let i = 0; i < 200; i += 1) {
      store.addUser({
        roomId: room.id,
        userId: `socket-${i}`,
        displayName: `User${i}`,
        isAdmin: false
      });
    }

    expect(() =>
      store.addUser({
        roomId: room.id,
        userId: 'socket-overflow',
        displayName: 'Overflow',
        isAdmin: false
      })
    ).toThrowError(AppError);
  });

  it('guards concurrent spins', () => {
    const room = store.createRoom({ options: ['A', 'B'] });

    store.startSpin(room.id);
    expect(() => store.startSpin(room.id)).toThrowError(AppError);

    store.cancelSpin(room.id);
    expect(() => store.startSpin(room.id)).not.toThrow();
  });

  it('removes option when removeOnSelect enabled', () => {
    const room = store.createRoom({
      options: ['A', 'B', 'C'],
      removeOnSelect: true
    });

    store.startSpin(room.id);
    const result = store.completeSpin({
      roomId: room.id,
      selectedIndex: 1,
      selectedValue: 'B',
      seed: 123,
      removeSelected: true
    });

    expect(result.selectedValue).toBe('B');
    expect(store.getRoom(room.id)?.options).toStrictEqual(['A', 'C']);
  });

  it('refreshes lastActivity on operations', () => {
    const room = store.createRoom();
    const initialActivity = room.lastActivity;

    vi.setSystemTime(new Date('2024-01-01T00:10:00.000Z'));
    store.refreshActivity(room.id);

    expect(store.getRoom(room.id)?.lastActivity).toBeGreaterThan(initialActivity);
  });
});
