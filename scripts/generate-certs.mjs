#!/usr/bin/env node
/**
 * Development helper to generate self-signed certificates for local HTTPS.
 *
 * The script shells out to `openssl` to create `certs/localhost.key` and
 * `certs/localhost.crt`, matching the defaults expected by the server config.
 *
 * Usage:
 *   npm run gen:certs        # generate if missing
 *   npm run gen:certs -- --force   # overwrite existing files
 */

import { mkdirSync, existsSync, chmodSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = resolve(__dirname, '..');
const CERT_DIR = resolve(projectRoot, 'certs');
const KEY_PATH = resolve(CERT_DIR, 'localhost.key');
const CERT_PATH = resolve(CERT_DIR, 'localhost.crt');

const argv = process.argv.slice(2);
const force = argv.includes('--force') || argv.includes('-f');

const ensureCertDirectory = () => {
  mkdirSync(CERT_DIR, { recursive: true });
};

const certsExist = () => existsSync(KEY_PATH) && existsSync(CERT_PATH);

const log = (message) => process.stdout.write(`${message}\n`);
const logError = (message) => process.stderr.write(`${message}\n`);

const generateCerts = () => {
  const opensslArgs = [
    'req',
    '-x509',
    '-newkey',
    'rsa:4096',
    '-nodes',
    '-keyout',
    KEY_PATH,
    '-out',
    CERT_PATH,
    '-days',
    '365',
    '-subj',
    '/CN=localhost'
  ];

  const result = spawnSync('openssl', opensslArgs, {
    stdio: 'inherit'
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`openssl exited with status ${result.status}`);
  }

  try {
    chmodSync(KEY_PATH, 0o600);
  } catch {
    // On Windows this may fail silently; ignore.
  }
};

const main = () => {
  ensureCertDirectory();

  if (certsExist() && !force) {
    log(
      `Certificates already exist at ${CERT_PATH} and ${KEY_PATH}. ` +
        'Use --force to overwrite.'
    );
    return;
  }

  try {
    generateCerts();
    log(`Self-signed certificate created:\n  Key:  ${KEY_PATH}\n  Cert: ${CERT_PATH}`);
    log('Trust the certificate in your OS/root store if necessary (see README).');
  } catch (error) {
    logError(
      'Failed to generate certificates. Ensure OpenSSL is installed and available in your PATH.'
    );
    logError(`Details: ${error.message}`);
    process.exitCode = 1;
  }
};

main();
