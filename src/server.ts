import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';

import { config } from './config.js';
import { createHttpApp } from './http/app.js';
import { logger } from './logger.js';
import { createSocketServer } from './ws/io.js';
import { RoomTtlManager } from './state/ttl.js';

const app = createHttpApp();

const start = (): void => {
  const certPath = config.https.certPath;
  const keyPath = config.https.keyPath;
  const httpsEnabled = Boolean(config.https.enabled && certPath && keyPath);

  let server: http.Server | https.Server;

  if (httpsEnabled) {
    logger.info('Starting HTTPS server.', {
      certPath,
      keyPath
    });
    const httpsOptions = {
      key: readFileSync(keyPath as string),
      cert: readFileSync(certPath as string)
    };
    server = https.createServer(httpsOptions, app);
  } else {
    if (config.env === 'production' && !config.https.allowHttpInProduction) {
      logger.error('HTTPS disabled in production. Server startup aborted.');
      process.exit(1);
      return;
    }
    if (config.env === 'production') {
      logger.warn(
        'Starting HTTP server in production because ALLOW_INSECURE_HTTP=true. Ensure TLS terminates at a trusted proxy.',
      );
    } else {
      logger.warn('Starting HTTP server without TLS (development fallback).');
    }
    server = http.createServer(app);
  }

  const io = createSocketServer(server);
  const ttlManager = new RoomTtlManager(io);
  ttlManager.start();

  server.listen(config.port, () => {
    logger.info('Server listening.', {
      port: config.port,
      env: config.env,
      protocol: httpsEnabled ? 'https' : 'http'
    });
  });

  server.on('error', (error) => {
    logger.error('Server error encountered.', {
      message: error.message,
      stack: error.stack
    });
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info('Received shutdown signal.', { signal });
    ttlManager.stop();
    io.close(() => {
      logger.info('Socket.IO server closed.');
      server.close((err) => {
        if (err) {
          logger.error('Error during shutdown.', {
            message: err.message,
            stack: err.stack
          });
          process.exit(1);
          return;
        }
        logger.info('Server closed gracefully.');
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start();
