import type { Request, Response, NextFunction } from 'express';
import { ZodError, type ZodIssue, type ZodTypeAny } from 'zod';

import { AppError } from '../http/errors.js';

const validationMessage = 'Invalid request payload.';

const normalizeIssues = (issues: ZodIssue[]): string =>
  issues[0]?.message ?? validationMessage;

type Infer<Schema extends ZodTypeAny> = Schema['_output'];

const createValidationError = (error: ZodError): AppError =>
  new AppError('VALIDATION_FAILED', normalizeIssues(error.issues), {
    cause: error
  });

export const validateBody =
  <Schema extends ZodTypeAny>(schema: Schema) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(createValidationError(result.error));
    }
    req.body = result.data;
    return next();
  };

export const validateQuery =
  <Schema extends ZodTypeAny>(schema: Schema) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(createValidationError(result.error));
    }
    req.query = result.data;
    return next();
  };

export const validateParams =
  <Schema extends ZodTypeAny>(schema: Schema) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      return next(createValidationError(result.error));
    }
    req.params = result.data;
    return next();
  };

export const parseWithSchema = <Schema extends ZodTypeAny>(
  schema: Schema,
  payload: unknown,
  message = validationMessage
): Infer<Schema> => {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new AppError('VALIDATION_FAILED', message, { cause: result.error });
  }
  return result.data;
};

export const assertSchema =
  <Schema extends ZodTypeAny>(schema: Schema, message = validationMessage) =>
  (payload: unknown): Infer<Schema> =>
    parseWithSchema(schema, payload, message);
