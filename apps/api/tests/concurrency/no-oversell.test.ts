import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index.js';
import { getPool, closePool } from '../../src/db/pool.js';
import { closeRedis } from '../../src/db/redis.js';
import { setStrategy } from '../../src/strategies/index.js';
import { seedLab, LAB_EVENT_ID, LAB_SEAT_ID } from '../../src/db/seedLab.js';
import { signToken } from '../../src/services/auth.service.js';

interface TestBuyer {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

describe('Concurrency & Lock Strategy Stampede Tests (Tracker.md T4.8)', () => {
  const buyers: TestBuyer[] = [];

  beforeAll(async () => {
    const pool = getPool();
    await pool.query('SELECT 1');

    // Create 50 distinct test users for the stampede
    const userValues: string[] = [];
    const params: unknown[] = [];

    for (let i = 1; i <= 50; i++) {
      const id = `0191eb70-8888-7000-8000-${String(i).padStart(12, '0')}`;
      const email = `contender_${i}@seatlock.test`;
      const name = `Contender ${i}`;
      const user = {
        id,
        email,
        name,
        role: 'buyer' as const,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const token = signToken(user);
      buyers.push({
        id,
        email,
        name,
        cookie: `sl_session=${token}`,
      });

      const offset = (i - 1) * 4;
      userValues.push(`($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, 'buyer')`);
      params.push(id, email, name, '$argon2id$v=19$m=65536,t=3,p=4$dummyhashfordemotesting');
    }

    await pool.query(
      `
      INSERT INTO users (id, email, name, password_hash, role)
      VALUES ${userValues.join(', ')}
      ON CONFLICT (id) DO NOTHING;
      `,
      params
    );
  });

  afterAll(async () => {
    // Clean up lab state so duplicate naive holds do not prevent index restoration
    await seedLab();
    // Restore default strategy
    await setStrategy('constraint');
    await closePool();
    await closeRedis();
  });

  // Test all 4 locking strategies with 50 parallel requests
  for (const strategy of ['constraint', 'pessimistic', 'optimistic', 'naive'] as const) {
    it(`strategy '${strategy}': 50 parallel requests contending for 1 seat`, async () => {
      // 1. Reset lab to fresh state with 1 seat
      await seedLab();
      await setStrategy(strategy);

      // 2. Fire 50 parallel hold requests for LAB_SEAT_ID
      const requests = buyers.map((buyer) => {
        const idempotencyKey = crypto.randomUUID();
        return request(app)
          .post('/api/holds')
          .set('Cookie', buyer.cookie)
          .set('Idempotency-Key', idempotencyKey)
          .send({
            eventId: LAB_EVENT_ID,
            seatIds: [LAB_SEAT_ID],
          });
      });

      const responses = await Promise.all(requests);

      const granted = responses.filter((r) => r.status === 201).length;
      const conflicts = responses.filter((r) => r.status === 409).length;
      const errors = responses.filter((r) => r.status >= 500).length;

      expect(errors).toBe(0);

      if (strategy === 'naive') {
        // The deliberate bug: without locking and without constraint,
        // multiple concurrent requests slip through the race window!
        expect(granted).toBeGreaterThan(1);
        console.log(`⚠️  Naive strategy demonstrated bug: granted ${granted} holds on 1 seat!`);
      } else {
        // Correct strategies: EXACTLY 1 winner, exactly 49 conflicts, 0 oversell
        expect(granted).toBe(1);
        expect(conflicts).toBe(49);
      }
    }, 20000);
  }

  // T4.8b: Deadlock test [A,B] vs [B,A]
  it('prevents ABBA deadlocks: requests for [A,B] and [B,A] simultaneously resolve without 40P01', async () => {
    const pool = getPool();
    await setStrategy('pessimistic');

    // Create 2 test seats
    const seatA = '0191eb70-9999-7000-8000-00000000000a';
    const seatB = '0191eb70-9999-7000-8000-00000000000b';

    await pool.query('DELETE FROM holds WHERE seat_id IN ($1, $2)', [seatA, seatB]);
    await pool.query(
      `
      INSERT INTO seats (id, event_id, section, row_label, seat_number, price_cents)
      VALUES 
        ($1, $3, 'stalls', 'Z', 1, 1000),
        ($2, $3, 'stalls', 'Z', 2, 1000)
      ON CONFLICT (id) DO NOTHING;
      `,
      [seatA, seatB, LAB_EVENT_ID]
    );

    // Racer 1 requests [seatA, seatB], Racer 2 requests [seatB, seatA]
    const key1 = crypto.randomUUID();
    const key2 = crypto.randomUUID();

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/holds')
        .set('Cookie', buyers[0].cookie)
        .set('Idempotency-Key', key1)
        .send({ eventId: LAB_EVENT_ID, seatIds: [seatA, seatB] }),
      request(app)
        .post('/api/holds')
        .set('Cookie', buyers[1].cookie)
        .set('Idempotency-Key', key2)
        .send({ eventId: LAB_EVENT_ID, seatIds: [seatB, seatA] }),
    ]);

    // Zero 500 / deadlock errors
    expect(res1.status).not.toBe(500);
    expect(res2.status).not.toBe(500);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]); // Exactly 1 winner, 1 conflict, 0 deadlock!
  });

  // T4.8c: Partial-failure test
  it('rolls back completely on partial failure: if seat B is taken, seat A is NOT held', async () => {
    const pool = getPool();
    await setStrategy('constraint');

    const seatA = '0191eb70-9999-7000-8000-00000000000a';
    const seatB = '0191eb70-9999-7000-8000-00000000000b';

    await pool.query('DELETE FROM holds WHERE seat_id IN ($1, $2)', [seatA, seatB]);

    // Hold seat B first
    const holdKey1 = crypto.randomUUID();
    const holdRes1 = await request(app)
      .post('/api/holds')
      .set('Cookie', buyers[0].cookie)
      .set('Idempotency-Key', holdKey1)
      .send({ eventId: LAB_EVENT_ID, seatIds: [seatB] });

    expect(holdRes1.status).toBe(201);

    // Another buyer tries to hold [seatA, seatB]
    const holdKey2 = crypto.randomUUID();
    const holdRes2 = await request(app)
      .post('/api/holds')
      .set('Cookie', buyers[1].cookie)
      .set('Idempotency-Key', holdKey2)
      .send({ eventId: LAB_EVENT_ID, seatIds: [seatA, seatB] });

    // Must be rejected with 409 SEAT_UNAVAILABLE
    expect(holdRes2.status).toBe(409);
    expect(holdRes2.body.error.code).toBe('SEAT_UNAVAILABLE');

    // Crucial check: verify seatA was NOT held due to transaction rollback
    const checkRes = await pool.query(
      `SELECT id FROM holds WHERE seat_id = $1 AND status IN ('active', 'converting')`,
      [seatA]
    );
    expect(checkRes.rows.length).toBe(0);
  });
});
