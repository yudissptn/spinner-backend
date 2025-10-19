const REDACTED = '***REDACTED***';

const SENSITIVE_KEYS = new Set([
  'adminToken',
  'token',
  'authorization',
  'Authorization',
  'password',
  'secret'
]);

type Serializable = Record<string, unknown> | unknown[] | string | number | boolean | null;

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  meta?: Serializable;
}

const isTestEnvironment =
  process.env.NODE_ENV === 'test' || String(process.env.VITEST).toLowerCase() === 'true';

const sanitizeMessage = (message: string): string =>
  message.replace(/adminToken=([^\s]+)/gi, `adminToken=${REDACTED}`);

const redactValue = (value: unknown, seen: WeakSet<object>): unknown => {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value as object)) {
    return '[Circular]';
  }

  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const clone: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key)) {
      clone[key] = REDACTED;
      continue;
    }

    clone[key] = redactValue(val, seen);
  }

  return clone;
};

const prepareMeta = (meta: unknown): Serializable | undefined => {
  if (meta === undefined) {
    return undefined;
  }

  if (meta instanceof Error) {
    return {
      name: meta.name,
      message: meta.message,
      stack: meta.stack
    };
  }

  if (typeof meta === 'object' && meta !== null) {
    return redactValue(meta, new WeakSet()) as Serializable;
  }

  if (typeof meta === 'string') {
    return sanitizeMessage(meta);
  }

  return meta as Serializable;
};

const writeLog = (level: LogLevel, message: string, meta?: unknown): void => {
  if (isTestEnvironment && level !== 'debug') {
    return;
  }

  const entry: LogEntry = {
    level,
    message: sanitizeMessage(message),
    timestamp: new Date().toISOString()
  };

  const preparedMeta = prepareMeta(meta);
  if (preparedMeta !== undefined) {
    entry.meta = preparedMeta;
  }

  // eslint-disable-next-line no-console
  const target =
    level === 'info'
      ? 'log'
      : level === 'debug'
        ? 'debug'
        : level;

  // eslint-disable-next-line no-console
  console[target](JSON.stringify(entry));
};

export const logger = {
  debug: (message: string, meta?: unknown): void => writeLog('debug', message, meta),
  info: (message: string, meta?: unknown): void => writeLog('info', message, meta),
  warn: (message: string, meta?: unknown): void => writeLog('warn', message, meta),
  error: (message: string, meta?: unknown): void => writeLog('error', message, meta)
};

export type Logger = typeof logger;
