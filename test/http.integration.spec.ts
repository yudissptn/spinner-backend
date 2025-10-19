
import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';

import { createHttpApp } from '../src/http/app.js';
import { roomStore } from '../src/state/store.js';
import { config } from '../src/config.js';

describe('HTTP integration', () => {
  beforeEach(() => {
    roomStore.reset();
  });

  it('creates a room via POST /rooms', async () => {
    const app = createHttpApp();
    const response = await request(app)
      .post('/rooms')
      .send({ options: ['Option A'], removeOnSelect: true })
      .expect(200);

    expect(response.body).toEqual({
      roomId: expect.any(String),
      adminToken: expect.any(String)
    });
  });

  it('rejects invalid payloads with validation envelope', async () => {
    const app = createHttpApp();
    const response = await request(app)
      .post('/rooms')
      .send({ options: [] })
      .expect(400);

    expect(response.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: expect.any(String)
      }
    });
  });

  it('applies rate limiting to POST /rooms', async () => {
    const app = createHttpApp();

    let successCount = 0;
    for (let i = 0; i < config.limits.rateLimitMax; i += 1) {
      const res = await request(app).post('/rooms').send({});
      if (res.status === 200) {
        successCount += 1;
      } else {
        expect(res.status).toBe(429);
        expect(res.body).toEqual({
          error: {
            code: 'RATE_LIMITED',
            message: expect.any(String)
          }
        });
        break;
      }
    }

    if (successCount === config.limits.rateLimitMax) {
      const response = await request(app).post('/rooms').send({}).expect(429);
      expect(response.body).toEqual({
        error: {
          code: 'RATE_LIMITED',
          message: expect.any(String)
        }
      });
      return;
    }

    expect(successCount).toBeLessThan(config.limits.rateLimitMax);
  });
});

