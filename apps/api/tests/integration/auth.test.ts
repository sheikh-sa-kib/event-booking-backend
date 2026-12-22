import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index.js';
import { getPool, closePool } from '../../src/db/pool.js';
import { closeRedis } from '../../src/db/redis.js';

import crypto from 'node:crypto';

describe('Auth & Idempotency Integration Tests', () => {
  beforeAll(async () => {
    // Ensure DB is responsive
    await getPool().query('SELECT 1');
  });

  afterAll(async () => {
    await closePool();
    await closeRedis();
  });

  const uniqueSuffix = Date.now();
  const testEmail = `integration_${uniqueSuffix}@seatlock.test`;
  const registerKey = crypto.randomUUID();
  let authCookie: string;

  it('rejects POST /api/auth/register without Idempotency-Key header', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email: testEmail,
        name: 'Integration User',
        password: 'secure-password-123',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('registers a new user with Idempotency-Key and sets sl_session cookie', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Idempotency-Key', registerKey)
      .send({
        email: testEmail,
        name: 'Integration User',
        password: 'secure-password-123',
      });

    expect(res.status).toBe(201);
    expect(res.body.user).toBeDefined();
    expect(res.body.user.email).toBe(testEmail);
    expect(res.body.user.password_hash).toBeUndefined(); // Never leak password hash

    // Verify cookie set
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies).toBeDefined();
    const sessionCookie = cookies.find((c) => c.startsWith('sl_session='));
    expect(sessionCookie).toBeDefined();
    authCookie = sessionCookie!.split(';')[0]!;
  });

  it('replaying registration with same key and body returns original 201 and Idempotent-Replay header', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Idempotency-Key', registerKey)
      .send({
        email: testEmail,
        name: 'Integration User',
        password: 'secure-password-123',
      });

    expect(res.status).toBe(201);
    expect(res.headers['idempotent-replay']).toBe('true');
    expect(res.body.user.email).toBe(testEmail);
  });

  it('reusing same key with a DIFFERENT payload returns 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Idempotency-Key', registerKey)
      .send({
        email: 'different@seatlock.test',
        name: 'Different User',
        password: 'secure-password-123',
      });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('fetches current user profile via GET /api/auth/me with session cookie', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Cookie', authCookie);

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(testEmail);
  });

  it('logs in successfully and returns 200', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: 'secure-password-123',
      });

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(testEmail);
  });

  it('rejects login with wrong password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: testEmail,
        password: 'wrong-password-999',
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('logs out and clears session cookie', async () => {
    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', authCookie);

    expect(res.status).toBe(204);
    const cookies = res.headers['set-cookie'] as unknown as string[];
    expect(cookies.some((c) => c.includes('Max-Age=0'))).toBe(true);
  });

  it('rejects GET /api/auth/me without session cookie', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
