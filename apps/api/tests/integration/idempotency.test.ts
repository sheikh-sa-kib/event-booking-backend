import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index.js';
import { closePool } from '../../src/db/pool.js';
import { closeRedis } from '../../src/db/redis.js';

describe('Idempotency Edge Cases', () => {
  afterAll(async () => {
    await closePool();
    await closeRedis();
  });

  it('rejects invalid non-UUID key format with 400 IDEMPOTENCY_KEY_INVALID', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Idempotency-Key', 'not-a-valid-uuid')
      .send({
        email: 'test_invalid@seatlock.test',
        name: 'Test',
        password: 'password-12345',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_INVALID');
  });
});
