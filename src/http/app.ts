import express, { type Request, type Response, type NextFunction } from 'express';

import { logger } from '../logger.js';
import { httpRouter } from './routes.js';
import { AppError, respondWithError, toHttpError } from './errors.js';
import { config } from '../config.js';

export const createHttpApp = (): express.Express => {
  const app = express();

  app.disable('x-powered-by');

  if (config.http.trustProxy !== false) {
    app.set('trust proxy', config.http.trustProxy);
  }

  app.use(express.json({ limit: '1mb' }));

  app.use('/', httpRouter);

  app.use((req, res) => {
    respondWithError(
      res,
      new AppError('ROOM_NOT_FOUND', 'Route not found.', {
        status: 404
      })
    );
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const { status, body, appError } = toHttpError(err);
    const logPayload = {
      path: req.path,
      method: req.method
    };
    if (appError.code === 'INTERNAL_ERROR') {
      logger.error('Unhandled error during request.', {
        ...logPayload,
        error: {
          message: appError.message,
          stack: appError.stack
        }
      });
    } else if (appError.code === 'VALIDATION_FAILED') {
      logger.warn('Validation failed.', {
        ...logPayload,
        message: appError.message
      });
    } else {
      logger.warn('Application error.', {
        ...logPayload,
        code: appError.code,
        message: appError.message
      });
    }
    res.status(status).json(body);
  });

  return app;
};
