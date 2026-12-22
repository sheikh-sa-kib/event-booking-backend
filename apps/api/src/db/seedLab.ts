import { getPool, closePool } from './pool.js';

export const LAB_EVENT_ID = '0191eb70-9999-7000-8000-000000000001';
export const LAB_SEAT_ID = '0191eb70-9999-7000-8000-000000000002';
export const LAB_VENUE_ID = '0191eb70-2222-7000-8000-000000000001'; // Karim Hall

export async function seedLab(): Promise<{ eventId: string; seatId: string }> {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Ensure Karim Hall exists
    await client.query(
      `
      INSERT INTO venues (id, name, city, timezone)
      VALUES ($1, 'Karim Hall', 'Dhaka', 'Asia/Dhaka')
      ON CONFLICT (id) DO NOTHING;
      `,
      [LAB_VENUE_ID]
    );

    // 2. Ensure "The Last Seat" event exists
    await client.query(
      `
      INSERT INTO events (id, venue_id, slug, title, description, starts_at, doors_at, status)
      VALUES (
        $1,
        $2,
        'the-last-seat',
        'The Last Seat: Contention Lab',
        '1-seat event designed for load testing concurrent holds and proving oversell = 0.',
        now() + interval '1 day',
        now() + interval '23 hours',
        'on_sale'
      )
      ON CONFLICT (id) DO UPDATE SET status = 'on_sale';
      `,
      [LAB_EVENT_ID, LAB_VENUE_ID]
    );

    // 3. Ensure the single seat exists and reset version to 0
    await client.query(
      `
      INSERT INTO seats (id, event_id, section, row_label, seat_number, price_cents, version)
      VALUES ($1, $2, 'stalls', 'A', 1, 50000, 0)
      ON CONFLICT (id) DO UPDATE SET version = 0;
      `,
      [LAB_SEAT_ID, LAB_EVENT_ID]
    );

    // 4. Clear any contention state (holds and bookings)
    await client.query(`DELETE FROM booking_seats WHERE seat_id = $1`, [LAB_SEAT_ID]);
    await client.query(`DELETE FROM bookings WHERE event_id = $1`, [LAB_EVENT_ID]);
    await client.query(`DELETE FROM holds WHERE event_id = $1`, [LAB_EVENT_ID]);
    await client.query(`DELETE FROM waitlist_entries WHERE event_id = $1`, [LAB_EVENT_ID]);

    await client.query('COMMIT');
    return { eventId: LAB_EVENT_ID, seatId: LAB_SEAT_ID };
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Failed to seed lab:', error);
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.includes('seedLab.ts')) {
  seedLab()
    .then(() => closePool())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
