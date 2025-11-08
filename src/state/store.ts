import { randomUUID } from 'node:crypto';

import { config } from '../config.js';
import { AppError } from '../http/errors.js';
import type { Room, RoomSnapshot, SpinResult, User } from '../types/domain.js';
import { spinLockManager } from '../util/concurrency.js';
import { logger } from '../logger.js';

type CreateRoomParams = {
  options?: string[];
  removeOnSelect?: boolean;
};

type AddUserParams = {
  roomId: string;
  userId: string;
  displayName: string;
  isAdmin: boolean;
  originalDisplayName?: string;
};

type UpdateOptionsParams = {
  roomId: string;
  options: string[];
};

type SetRemoveOnSelectParams = {
  roomId: string;
  removeOnSelect: boolean;
};

type StartSpinParams = {
  roomId: string;
  selectedIndex: number;
  selectedValue: string;
  seed: number;
  removeSelected: boolean;
};

export class RoomStore {
  #rooms = new Map<string, Room>();
  #socketToRoom = new Map<string, string>();

  createRoom(params: CreateRoomParams = {}): Room {
    const roomId = randomUUID();
    const adminToken = randomUUID();
    const options = params.options ? this.#normalizeOptions(params.options) : [];

    const room: Room = {
      id: roomId,
      adminToken,
      options,
      users: {},
      removeOnSelect: params.removeOnSelect ?? false,
      lastActivity: Date.now(),
      spinInProgress: false,
    };

    this.#rooms.set(roomId, room);
    return room;
  }

  getRoom(roomId: string): Room | undefined {
    return this.#rooms.get(roomId);
  }

  requireRoom(roomId: string): Room {
    const room = this.getRoom(roomId);
    if (!room) {
      throw new AppError('ROOM_NOT_FOUND');
    }
    return room;
  }

  verifyAdmin(roomId: string, adminToken: string): Room {
    const room = this.requireRoom(roomId);
    if (room.adminToken !== adminToken) {
      throw new AppError('INVALID_TOKEN');
    }
    return room;
  }

  addUser(params: AddUserParams): User {
    const room = this.requireRoom(params.roomId);

    if (Object.keys(room.users).length >= config.limits.maxUsers) {
      throw new AppError('FORBIDDEN', 'Room is full.');
    }

    const disambiguatedName = this.#disambiguateName(room, params.displayName);
    const user: User = {
      id: params.userId,
      displayName: disambiguatedName,
      originalDisplayName: params.originalDisplayName ?? params.displayName,
      isAdmin: params.isAdmin,
    };

    room.users[params.userId] = user;

    logger.info('Room.', room);
    this.#socketToRoom.set(params.userId, params.roomId);
    this.#touch(room);
    return user;
  }

  removeUser(socketId: string): { room: Room; user: User } | null {
    const roomId = this.#socketToRoom.get(socketId);
    if (!roomId) {
      return null;
    }

    const room = this.requireRoom(roomId);
    const user = room.users[socketId];
    logger.info('Removing user from room.', { ...user });
    if (!user) {
      this.#socketToRoom.delete(socketId);
      return null;
    }

    delete room.users[socketId];
    this.#socketToRoom.delete(socketId);
    this.#touch(room);
    return { room, user };
  }

  updateOptions(params: UpdateOptionsParams): Room {
    const room = this.requireRoom(params.roomId);
    room.options = this.#normalizeOptions(params.options);
    this.#touch(room);
    return room;
  }

  setRemoveOnSelect(params: SetRemoveOnSelectParams): Room {
    const room = this.requireRoom(params.roomId);
    room.removeOnSelect = params.removeOnSelect;
    this.#touch(room);
    return room;
  }

  startSpin(roomId: string): Room {
    spinLockManager.acquire(roomId);
    try {
      const room = this.requireRoom(roomId);
      if (room.spinInProgress) {
        throw new AppError('CONFLICT_SPIN_IN_PROGRESS');
      }
      room.spinInProgress = true;
      this.#touch(room);
      return room;
    } catch (error) {
      spinLockManager.release(roomId);
      throw error;
    }
  }

  cancelSpin(roomId: string): void {
    const room = this.requireRoom(roomId);
    if (!room.spinInProgress) {
      return;
    }
    room.spinInProgress = false;
    this.#touch(room);
    spinLockManager.release(roomId);
  }

  completeSpin(params: StartSpinParams): SpinResult {
    const room = this.requireRoom(params.roomId);
    room.spinInProgress = false;
    if (params.removeSelected && room.options[params.selectedIndex]) {
      room.options.splice(params.selectedIndex, 1);
    }
    this.#touch(room);
    spinLockManager.release(room.id);
    return {
      seed: params.seed,
      selectedIndex: params.selectedIndex,
      selectedValue: params.selectedValue,
      ts: Date.now(),
    };
  }

  deleteRoom(roomId: string): void {
    const room = this.#rooms.get(roomId);
    if (!room) {
      return;
    }

    Object.keys(room.users).forEach((socketId) => {
      this.#socketToRoom.delete(socketId);
    });

    this.#rooms.delete(roomId);
    spinLockManager.clear(roomId);
  }

  getSnapshot(roomId: string): RoomSnapshot {
    const room = this.requireRoom(roomId);
    return {
      roomId: room.id,
      options: [...room.options],
      users: Object.values(room.users),
      removeOnSelect: room.removeOnSelect,
      ts: Date.now(),
    };
  }

  listRooms(): Room[] {
    return [...this.#rooms.values()];
  }

  refreshActivity(roomId: string): void {
    const room = this.requireRoom(roomId);
    this.#touch(room);
  }

  reset(): void {
    this.#rooms.clear();
    this.#socketToRoom.clear();
  }

  #normalizeOptions(options: string[]): string[] {
    const deduped = new Map<string, string>();
    options.forEach((option) => {
      const trimmed = option.trim();
      const key = trimmed.toLocaleLowerCase();
      if (!deduped.has(key)) {
        deduped.set(key, trimmed);
      }
    });
    return [...deduped.values()];
  }

  #disambiguateName(room: Room, displayName: string): string {
    const normalized = displayName.trim();
    const existingUsers = Object.values(room.users);
    const duplicates = existingUsers.filter((user) => user.originalDisplayName === normalized);
    if (duplicates.length === 0) {
      return normalized;
    }
    return `${normalized}#${duplicates.length + 1}`;
  }

  #touch(room: Room): void {
    room.lastActivity = Date.now();
  }
}

export const roomStore = new RoomStore();
