import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = resolve(__dirname, '..');

loadEnv();

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().max(65535).default(8443),
    CERT_PATH: z.string().min(1).default('./certs/localhost.crt'),
    KEY_PATH: z.string().min(1).default('./certs/localhost.key'),
    ALLOW_INSECURE_HTTP: z
      .string()
      .optional()
      .transform((value) => {
        if (!value) {
          return false;
        }
        const normalized = value.trim().toLowerCase();
        return ['1', 'true', 'yes', 'on'].includes(normalized);
      }),
    TRUST_PROXY: z.string().optional(),
    MAX_USERS: z.coerce.number().int().positive().default(200),
    MAX_OPTIONS: z.coerce.number().int().positive().default(200),
    ROOM_TTL_MS: z.coerce.number().int().positive().default(3_600_000),
    CLEANUP_INTERVAL_MS: z.coerce.number().int().positive().default(300_000),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(300_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10)
  })
  .strip();

const rawEnv = envSchema.parse(process.env);

const resolvedCertPath = resolve(projectRoot, rawEnv.CERT_PATH);
const resolvedKeyPath = resolve(projectRoot, rawEnv.KEY_PATH);

const certExists = existsSync(resolvedCertPath);
const keyExists = existsSync(resolvedKeyPath);

const httpsEnabled = certExists && keyExists;

if (rawEnv.NODE_ENV === 'production' && !httpsEnabled && !rawEnv.ALLOW_INSECURE_HTTP) {
  throw new Error(
    'HTTPS certificates are required in production. Provide CERT_PATH and KEY_PATH that point to readable files.',
  );
}

const parseTrustProxy = (value?: string): boolean | number | string | null => {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const normalized = trimmed.toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }

  const asNumber = Number(trimmed);
  if (!Number.isNaN(asNumber)) {
    return asNumber;
  }

  return trimmed;
};

const parsedTrustProxy = parseTrustProxy(rawEnv.TRUST_PROXY);
const trustProxySetting =
  parsedTrustProxy === null ? (rawEnv.ALLOW_INSECURE_HTTP ? true : false) : parsedTrustProxy;

export const config = Object.freeze({
  env: rawEnv.NODE_ENV,
  port: rawEnv.PORT,
  https: {
    enabled: httpsEnabled,
    certPath: httpsEnabled ? resolvedCertPath : null,
    keyPath: httpsEnabled ? resolvedKeyPath : null,
    allowHttpInProduction: rawEnv.ALLOW_INSECURE_HTTP ?? false
  },
  http: {
    trustProxy: trustProxySetting
  },
  limits: {
    maxUsers: rawEnv.MAX_USERS,
    maxOptions: rawEnv.MAX_OPTIONS,
    rateLimitWindowMs: rawEnv.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: rawEnv.RATE_LIMIT_MAX
  },
  ttl: {
    roomTtlMs: rawEnv.ROOM_TTL_MS,
    cleanupIntervalMs: rawEnv.CLEANUP_INTERVAL_MS
  },
  runtimePaths: {
    projectRoot
  }
});

export type AppConfig = typeof config;
