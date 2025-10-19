import type { Server as HttpServer } from 'node:http';
import type { Server as HttpsServer } from 'node:https';

import { Server as SocketIOServer } from 'socket.io';

import { config } from '../config.js';
import { logger } from '../logger.js';
import { registerSocketHandlers } from './handlers.js';

type HttpLikeServer = HttpServer | HttpsServer;

const connectionCounters = new Map<
  string,
  {
    count: number;
    timer: NodeJS.Timeout;
  }
>();

const allowConnection = (address: string): boolean => {
  const max = config.limits.rateLimitMax;
  const windowMs = config.limits.rateLimitWindowMs;
  let entry = connectionCounters.get(address);
  if (!entry) {
    const timer = setTimeout(() => {
      connectionCounters.delete(address);
    }, windowMs);
    timer.unref();
    entry = { count: 1, timer };
    connectionCounters.set(address, entry);
    return true;
  }
  if (entry.count >= max) {
    return false;
  }
  entry.count += 1;
  return true;
};

export const createSocketServer = (server: HttpLikeServer): SocketIOServer => {
  const io = new SocketIOServer(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type']
    }
  });

  io.use((socket, next) => {
    const address = socket.handshake.address ?? 'unknown';
    if (!allowConnection(address)) {
      logger.warn('Socket connection rate limited.', { address });
      return next(new Error('RATE_LIMITED'));
    }
    return next();
  });

  io.on('connection', (socket) => {
    logger.info('Socket connected.', { socketId: socket.id });
    registerSocketHandlers(io, socket);
  });

  io.engine.on('connection_error', (err) => {
    logger.warn('Socket connection error.', {
      code: err.code,
      message: err.message
    });
  });

  server.on('close', () => {
    connectionCounters.clear();
  });

  return io;
};
