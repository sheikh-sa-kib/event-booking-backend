import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../../src/index.js';
import { getPool, closePool } from '../../src/db/pool.js';
import { closeRedis } from '../../src/db/redis.js';

describe('Events & Seat Map Read Routes', () => {
  beforeAll(async () => {
    await getPool().query('SELECT 1');
  });

  afterAll(async () => {
    await closePool();
    await closeRedis();
  });

  let sampleEventId: string;
  let sampleEventSlug: string;

  it('GET /api/events returns paginated list of on_sale events with price ranges and seat counts', async () => {
    const res = await request(app).get('/api/events');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('public');
    expect(res.body.items).toBeDefined();
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items.length).toBeGreaterThan(0);

    const event192 = res.body.items.find((i: { totalSeats: number }) => i.totalSeats === 192) ?? res.body.items[0];
    sampleEventId = event192.id;
    sampleEventSlug = event192.slug;

    expect(event192.title).toBeDefined();
    expect(event192.venue).toBeDefined();
    expect(event192.venue.name).toBeDefined();
    expect(event192.minPriceCents).toBeGreaterThan(0);
    expect(event192.totalSeats).toBeGreaterThan(0);
    expect(event192.availableSeats).toBeLessThanOrEqual(event192.totalSeats);
  });

  it('GET /api/events/:id returns single event by UUID or slug', async () => {
    const resById = await request(app).get(`/api/events/${sampleEventId}`);
    expect(resById.status).toBe(200);
    expect(resById.body.event.id).toBe(sampleEventId);

    const resBySlug = await request(app).get(`/api/events/${sampleEventSlug}`);
    expect(resBySlug.status).toBe(200);
    expect(resBySlug.body.event.slug).toBe(sampleEventSlug);
  });

  it('GET /api/events/:id returns 404 for nonexistent event', async () => {
    const res = await request(app).get('/api/events/nonexistent-event-slug');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('GET /api/events/:id/seats returns all seats with status, labels, and serverTime', async () => {
    const res = await request(app).get(`/api/events/${sampleEventId}/seats`);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body.serverTime).toBeDefined();
    expect(Array.isArray(res.body.seats)).toBe(true);
    expect(res.body.seats.length).toBe(192); // Standard auditorium size

    const seat = res.body.seats[0];
    expect(seat.id).toBeDefined();
    expect(seat.label).toMatch(/^[A-Z]-[0-9]+$/);
    expect(seat.rowLabel).toBeDefined();
    expect(seat.seatNumber).toBeDefined();
    expect(['available', 'held', 'held_by_me', 'booked']).toContain(seat.status);
    expect(seat.priceCents).toBeGreaterThan(0);
  });

  it('GET /api/events/:id/stats returns accurate seat metrics and revenue', async () => {
    const res = await request(app).get(`/api/events/${sampleEventId}/stats`);

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(192);
    expect(res.body.available + res.body.held + res.body.booked).toBe(res.body.total);
    expect(typeof res.body.revenueCents).toBe('number');
  });

  it('GET /api/events pages through events that share a start time without skipping any', async () => {
    const pool = getPool();
    const ids = ['0191eb70-9999-7000-8000-0000000000a1', '0191eb70-9999-7000-8000-0000000000a2'];
    for (const [i, id] of ids.entries()) {
      await pool.query(
        `INSERT INTO events (id, venue_id, slug, title, starts_at, status)
         VALUES ($1, (SELECT id FROM venues LIMIT 1), $2, 'Tie', '2099-01-01T00:00:00Z', 'on_sale')
         ON CONFLICT (id) DO UPDATE SET status = 'on_sale'`,
        [id, `keyset-tie-${i}`]
      );
    }

    try {
      const first = await request(app)
        .get('/api/events')
        .query({ limit: 1, cursor: '2098-12-31T23:59:59.999Z,00000000-0000-0000-0000-000000000000' });
      expect(first.status).toBe(200);
      expect(first.body.items.map((e: { id: string }) => e.id)).toEqual([ids[0]]);

      const second = await request(app).get('/api/events').query({ limit: 1, cursor: first.body.nextCursor });
      expect(second.body.items.map((e: { id: string }) => e.id)).toEqual([ids[1]]);

      const bad = await request(app).get('/api/events').query({ limit: 'abc' });
      expect(bad.status).toBe(400);
    } finally {
      // Park rather than delete: the ledger's no-update rule makes events undeletable
      await pool.query(`UPDATE events SET status = 'cancelled' WHERE id = ANY($1::uuid[])`, [ids]);
    }
  });
});
