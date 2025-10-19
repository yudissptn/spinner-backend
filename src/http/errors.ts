import type { Response } from 'express';
import type { Socket } from 'socket.io';
import { ZodError } from 'zod';

import type { ErrorEnvelope } from '../types/api.js';
import type { ErrorCode } from '../types/domain.js';

const DEFAULT_STATUS: Record<ErrorCode, number> = {
  ROOM_NOT_FOUND: 404,
  INVALID_TOKEN: 401,
  FORBIDDEN: 403,
  VALIDATION_FAILED: 400,
  CONFLICT_SPIN_IN_PROGRESS: 409,
  NO_OPTIONS: 400,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500
};

const DEFAULT_MESSAGES: Record<ErrorCode, string> = {
  ROOM_NOT_FOUND: 'Room not found.',
  INVALID_TOKEN: 'Invalid admin token.',
  FORBIDDEN: 'Action is forbidden.',
  VALIDATION_FAILED: 'Invalid request payload.',
  CONFLICT_SPIN_IN_PROGRESS: 'Spin already in progress.',
  NO_OPTIONS: 'No spin options available.',
  RATE_LIMITED: 'Too many requests. Try again later.',
  INTERNAL_ERROR: 'Unexpected server error.'
};

export interface AppErrorOptions {
  status?: number;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;

  constructor(code: ErrorCode, message?: string, options?: AppErrorOptions) {
    super(message ?? DEFAULT_MESSAGES[code], { cause: options?.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = options?.status ?? DEFAULT_STATUS[code];
  }
}

export const isAppError = (error: unknown): error is AppError =>
  error instanceof AppError;

export const toAppError = (error: unknown): AppError => {
  if (isAppError(error)) {
    return error;
  }

  if (error instanceof ZodError) {
    return new AppError('VALIDATION_FAILED', error.issues[0]?.message, { cause: error });
  }

  return new AppError('INTERNAL_ERROR', undefined, { cause: error });
};

export const toErrorEnvelope = (error: AppError): ErrorEnvelope => ({
  error: {
    code: error.code,
    message: error.message
  }
});

export const toHttpError = (error: unknown): { status: number; body: ErrorEnvelope; appError: AppError } => {
  const appError = toAppError(error);
  return {
    status: appError.status,
    body: toErrorEnvelope(appError),
    appError
  };
};

export const respondWithError = (res: Response, error: unknown): void => {
  const { status, body } = toHttpError(error);
  res.status(status).json(body);
};

export const emitWsError = (socket: Socket, code: ErrorCode, message?: string): void => {
  const envelope: ErrorEnvelope = {
    error: {
      code,
      message: message ?? DEFAULT_MESSAGES[code]
    }
  };
  socket.emit('error', envelope);
};
