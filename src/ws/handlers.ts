import type { Server, Socket, DisconnectReason } from 'socket.io';

import { logger } from '../logger.js';
import { roomStore } from '../state/store.js';
import type {
  StateUpdatePayload,
  UserJoinedPayload,
  UserLeftPayload,
  SpinStartedPayload,
  SpinResultPayload
} from '../types/api.js';
import { emitWsError, toAppError, AppError } from '../http/errors.js';
import { parseWithSchema } from '../validation/middleware.js';
import {
  joinRoomSchema,
  requestStateSchema,
  updateOptionsSchema,
  setRemoveOnSelectSchema,
  startSpinSchema
} from '../validation/schemas.js';
import { selectBySeed } from '../util/prng.js';

export interface SocketContext {
  io: Server;
  socket: Socket;
}

interface SocketData {
  roomId: string | null;
  isAdmin: boolean;
  displayName?: string;
}

const handleDisconnect = (context: SocketContext, reason: DisconnectReason): void => {
  const socketId = context.socket.id;
  const result = roomStore.removeUser(socketId);

  if (result) {
    const { room, user } = result;
    const userLeft: UserLeftPayload = { userId: user.id };
    context.io.to(room.id).emit('user_left', userLeft);

    const snapshot = roomStore.getSnapshot(room.id);
    const stateUpdate: StateUpdatePayload = snapshot;
    context.io.to(room.id).emit('state_update', stateUpdate);

    logger.info('User disconnected and removed from room.', {
      socketId,
      roomId: room.id
    });
  } else {
    logger.info('Socket disconnected.', {
      socketId,
      reason
    });
  }
};

const handleError = (context: SocketContext, error: unknown): void => {
  logger.warn('Socket error reported.', {
    socketId: context.socket.id,
    message: error instanceof Error ? error.message : 'Unknown error'
  });
};

export const registerSocketHandlers = (io: Server, socket: Socket): void => {
  const context: SocketContext = { io, socket };

  socket.data = {
    roomId: null,
    isAdmin: false
  };

  socket.on('join_room', async (payload) => {
    let userAdded = false;
    try {
      const { roomId, displayName, adminToken } = parseWithSchema(joinRoomSchema, payload);
      const socketData = socket.data as SocketData;

      if (socketData.roomId && socketData.roomId !== roomId) {
        throw new AppError('FORBIDDEN', 'Socket already joined another room.');
      }

      if (adminToken) {
        roomStore.verifyAdmin(roomId, adminToken);
      } else {
        roomStore.requireRoom(roomId);
      }

      if (socketData.roomId === roomId) {
        const snapshot = roomStore.getSnapshot(roomId);
        socket.emit('state_update', snapshot);
        return;
      }

      const user = roomStore.addUser({
        roomId,
        userId: socket.id,
        displayName,
        originalDisplayName: displayName,
        isAdmin: Boolean(adminToken)
      });
      userAdded = true;

      await socket.join(roomId);

      socket.data = {
        roomId,
        isAdmin: user.isAdmin,
        displayName: user.displayName
      };

      const userJoined: UserJoinedPayload = { user };
      io.to(roomId).emit('user_joined', userJoined);

      const snapshot = roomStore.getSnapshot(roomId);
      const stateUpdate: StateUpdatePayload = snapshot;
      io.to(roomId).emit('state_update', stateUpdate);

      logger.info('Socket joined room.', {
        socketId: socket.id,
        roomId,
        isAdmin: user.isAdmin
      });
    } catch (error) {
      const appError = toAppError(error);
      if (userAdded) {
        roomStore.removeUser(socket.id);
        socket.data = {
          roomId: null,
          isAdmin: false
        };
      }
      emitWsError(socket, appError.code, appError.message);
      logger.warn('Failed to process join_room.', {
        socketId: socket.id,
        code: appError.code,
        message: appError.message
      });
    }
  });

  socket.on('request_state', (payload) => {
    try {
      const { roomId } = parseWithSchema(requestStateSchema, payload);
      const socketData = socket.data as SocketData;

      if (socketData.roomId !== roomId) {
        throw new AppError('FORBIDDEN', 'Socket is not joined to requested room.');
      }

      roomStore.refreshActivity(roomId);
      const snapshot = roomStore.getSnapshot(roomId);
      const stateUpdate: StateUpdatePayload = snapshot;
      socket.emit('state_update', stateUpdate);
    } catch (error) {
      const appError = toAppError(error);
      emitWsError(socket, appError.code, appError.message);
      logger.warn('Failed to process request_state.', {
        socketId: socket.id,
        code: appError.code,
        message: appError.message
      });
    }
  });

  socket.on('update_options', (payload) => {
    try {
      const { roomId, options } = parseWithSchema(updateOptionsSchema, payload);
      const socketData = socket.data as SocketData;

      if (socketData.roomId !== roomId) {
        throw new AppError('FORBIDDEN', 'Socket is not joined to requested room.');
      }

      if (!socketData.isAdmin) {
        throw new AppError('FORBIDDEN', 'Only room admins can update options.');
      }

      roomStore.updateOptions({
        roomId,
        options
      });

      const snapshot = roomStore.getSnapshot(roomId);
      const stateUpdate: StateUpdatePayload = snapshot;
      io.to(roomId).emit('state_update', stateUpdate);

      logger.info('Options updated for room.', {
        socketId: socket.id,
        roomId,
        optionCount: options.length
      });
    } catch (error) {
      const appError = toAppError(error);
      emitWsError(socket, appError.code, appError.message);
      logger.warn('Failed to process update_options.', {
        socketId: socket.id,
        code: appError.code,
        message: appError.message
      });
    }
  });

  socket.on('set_remove_on_select', (payload) => {
    try {
      const { roomId, removeOnSelect } = parseWithSchema(setRemoveOnSelectSchema, payload);
      const socketData = socket.data as SocketData;

      if (socketData.roomId !== roomId) {
        throw new AppError('FORBIDDEN', 'Socket is not joined to requested room.');
      }

      if (!socketData.isAdmin) {
        throw new AppError('FORBIDDEN', 'Only room admins can update removeOnSelect.');
      }

      roomStore.setRemoveOnSelect({
        roomId,
        removeOnSelect
      });

      const snapshot = roomStore.getSnapshot(roomId);
      const stateUpdate: StateUpdatePayload = snapshot;
      io.to(roomId).emit('state_update', stateUpdate);

      logger.info('removeOnSelect toggled for room.', {
        socketId: socket.id,
        roomId,
        removeOnSelect
      });
    } catch (error) {
      const appError = toAppError(error);
      emitWsError(socket, appError.code, appError.message);
      logger.warn('Failed to process set_remove_on_select.', {
        socketId: socket.id,
        code: appError.code,
        message: appError.message
      });
    }
  });

  socket.on('start_spin', async (payload) => {
    let spinLocked = false;
    let spinRoomId: string | null = null;
    try {
      const { roomId, seed } = parseWithSchema(startSpinSchema, payload);
      const socketData = socket.data as SocketData;

      if (socketData.roomId !== roomId) {
        throw new AppError('FORBIDDEN', 'Socket is not joined to requested room.');
      }

      if (!socketData.isAdmin) {
        throw new AppError('FORBIDDEN', 'Only room admins can start a spin.');
      }

      const room = roomStore.startSpin(roomId);
      spinLocked = true;
      spinRoomId = roomId;

      if (room.options.length === 0) {
        throw new AppError('NO_OPTIONS', 'No options available to spin.');
      }

      const { index: selectedIndex, value: selectedValue } = selectBySeed(
        [...room.options],
        seed
      );

      const spinStarted: SpinStartedPayload = {
        seed,
        ts: Date.now()
      };
      io.to(roomId).emit('spin_started', spinStarted);

      const spinResult = roomStore.completeSpin({
        roomId,
        selectedIndex,
        selectedValue,
        seed,
        removeSelected: room.removeOnSelect
      });
      spinLocked = false;

      const resultPayload: SpinResultPayload = spinResult;
      io.to(roomId).emit('spin_result', resultPayload);

      if (room.removeOnSelect) {
        const snapshot = roomStore.getSnapshot(roomId);
        const stateUpdate: StateUpdatePayload = snapshot;
        io.to(roomId).emit('state_update', stateUpdate);
      }

      logger.info('Spin completed.', {
        socketId: socket.id,
        roomId,
        selectedIndex: resultPayload.selectedIndex,
        selectedValue: resultPayload.selectedValue
      });
    } catch (error) {
      const appError = toAppError(error);
      if (spinLocked && spinRoomId) {
        roomStore.cancelSpin(spinRoomId);
      }
      emitWsError(socket, appError.code, appError.message);
      logger.warn('Failed to process start_spin.', {
        socketId: socket.id,
        roomId: spinRoomId ?? 'unknown',
        code: appError.code,
        message: appError.message
      });
    }
  });

  socket.on('disconnect', (reason) => handleDisconnect(context, reason));
  socket.on('error', (err) => handleError(context, err));
};
