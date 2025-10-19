import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import cors from 'cors';

import { config } from '../config.js';
import { logger } from '../logger.js';
import type {
  CreateRoomRequest,
  CreateRoomResponse,
  HealthResponse
} from '../types/api.js';
import { roomStore } from '../state/store.js';
import { validateBody } from '../validation/middleware.js';
import { createRoomSchema } from '../validation/schemas.js';
import { AppError, respondWithError } from './errors.js';

const router = Router();

const createRoomLimiter = rateLimit({
  windowMs: config.limits.rateLimitWindowMs,
  limit: config.limits.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    respondWithError(res, new AppError('RATE_LIMITED'));
  }
});

router.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type']
  })
);

router.use((req, _res, next) => {
  logger.info('HTTP request received.', {
    method: req.method,
    path: req.path
  });
  next();
});

router.post(
  '/rooms',
  createRoomLimiter,
  validateBody(createRoomSchema),
  (req, res, next) => {
    try {
      const body = req.body as CreateRoomRequest;
      const room = roomStore.createRoom({
        options: body.options,
        removeOnSelect: body.removeOnSelect
      });
      const response: CreateRoomResponse = {
        roomId: room.id,
        adminToken: room.adminToken
      };
      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  }
);

router.get('/healthz', (_req, res) => {
  const payload: HealthResponse = { status: 'ok' };
  res.json(payload);
});

router.get('/readyz', (_req, res) => {
  const payload: HealthResponse = { status: 'ok' };
  res.json(payload);
});

export { router as httpRouter };
