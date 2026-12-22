import { getPool, closePool } from './pool.js';

export interface IntegrityCheckResult {
  checkNumber: number;
  name: string;
  violationsCount: number;
  passed: boolean;
  violations: Array<Record<string, unknown>>;
}

export async function verifyIntegrity(): Promise<{ passed: boolean; results: IntegrityCheckResult[] }> {
  const pool = getPool();
  const client = await pool.connect();

  const queries = [
    {
      checkNumber: 1,
      name: 'No seat sold twice (booking_status in pending, confirmed)',
      sql: `
        SELECT seat_id, count(*) as count
        FROM booking_seats
        WHERE booking_status in ('pending','confirmed')
        GROUP BY seat_id
        HAVING count(*) > 1;
      `,
    },
    {
      checkNumber: 2,
      name: 'No seat with two live holds (status in active, converting)',
      sql: `
        SELECT seat_id, count(*) as count
        FROM holds
        WHERE status in ('active','converting')
        GROUP BY seat_id
        HAVING count(*) > 1;
      `,
    },
    {
      checkNumber: 3,
      name: 'No live hold on a sold seat',
      sql: `
        SELECT h.seat_id
        FROM holds h
        JOIN booking_seats bs ON bs.seat_id = h.seat_id
        WHERE h.status in ('active','converting')
          AND bs.booking_status in ('pending','confirmed');
      `,
    },
    {
      checkNumber: 4,
      name: 'No confirmed booking without payment reference and paid_at',
      sql: `
        SELECT id
        FROM bookings
        WHERE status = 'confirmed'
          AND (paid_at IS NULL OR payment_ref IS NULL);
      `,
    },
    {
      checkNumber: 5,
      name: 'Booking totals match their seats sum',
      sql: `
        SELECT b.id, b.total_cents, x.s as seats_sum
        FROM bookings b
        JOIN (
          SELECT booking_id, sum(price_cents) as s
          FROM booking_seats
          GROUP BY booking_id
        ) x ON x.booking_id = b.id
        WHERE b.total_cents <> x.s;
      `,
    },
    {
      checkNumber: 6,
      name: 'No active hold outliving its event',
      sql: `
        SELECT h.id, h.event_id, e.starts_at
        FROM holds h
        JOIN events e ON e.id = h.event_id
        WHERE h.status = 'active'
          AND e.starts_at < now() - interval '1 day';
      `,
    },
  ];

  const results: IntegrityCheckResult[] = [];
  let allPassed = true;

  console.log('🔍 Running Database Integrity Verification Suite (6 assertions)...');
  console.log('----------------------------------------------------------------------');

  try {
    for (const q of queries) {
      const res = await client.query(q.sql);
      const passed = res.rows.length === 0;
      if (!passed) allPassed = false;

      results.push({
        checkNumber: q.checkNumber,
        name: q.name,
        violationsCount: res.rows.length,
        passed,
        violations: res.rows,
      });

      const mark = passed ? '✅ PASS' : '❌ FAIL';
      console.log(`${mark} [Assertion ${q.checkNumber}] ${q.name} (violations: ${res.rows.length})`);
    }

    console.log('----------------------------------------------------------------------');
    if (allPassed) {
      console.log('🎉 All 6 data integrity assertions passed! 0 oversell, 0 conflicting holds.');
    } else {
      console.error('🚨 Integrity check failed with violations!');
    }

    return { passed: allPassed, results };
  } finally {
    client.release();
  }
}

if (process.argv[1]?.includes('verifyIntegrity.ts')) {
  verifyIntegrity()
    .then(({ passed }) => {
      closePool();
      if (!passed) process.exit(1);
    })
    .catch((err) => {
      console.error('Verification error:', err);
      closePool();
      process.exit(1);
    });
}
