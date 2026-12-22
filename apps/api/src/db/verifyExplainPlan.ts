import { getPool, closePool } from './pool.js';

async function verifyExplainPlan(): Promise<void> {
  const pool = getPool();

  try {
    // Pick an event
    const eventRes = await pool.query(`SELECT id FROM events WHERE status = 'on_sale' LIMIT 1`);
    if (eventRes.rows.length === 0) {
      throw new Error('No on_sale events found to test EXPLAIN plan');
    }
    const eventId = eventRes.rows[0].id;
    const viewerId = '00000000-0000-0000-0000-000000000000';

    const explainQuery = `
      EXPLAIN (ANALYZE, BUFFERS)
      SELECT 
        s.id,
        s.label,
        s.row_label,
        s.seat_number,
        s.section,
        s.price_cents,
        CASE
          WHEN bs.seat_id IS NOT NULL THEN 'booked'
          WHEN h.id IS NOT NULL AND h.user_id = $2 THEN 'held_by_me'
          WHEN h.id IS NOT NULL THEN 'held'
          ELSE 'available'
        END AS status,
        h.hold_group_id,
        h.expires_at
      FROM seats s
      LEFT JOIN holds h
        ON h.seat_id = s.id
       AND h.status IN ('active', 'converting')
       AND h.expires_at > now()
      LEFT JOIN booking_seats bs
        ON bs.seat_id = s.id
       AND bs.booking_status IN ('pending', 'confirmed')
      WHERE s.event_id = $1
      ORDER BY s.row_label, s.seat_number;
    `;

    const res = await pool.query(explainQuery, [eventId, viewerId]);
    const planText = res.rows.map((r: { 'QUERY PLAN': string }) => r['QUERY PLAN']).join('\n');

    console.log('=== EXPLAIN (ANALYZE, BUFFERS) PLAN ===');
    console.log(planText);
    console.log('=======================================');

    // Assert no Seq Scan on holds
    if (planText.toLowerCase().includes('seq scan on holds')) {
      throw new Error('VIOLATION: Seq scan on holds detected in hot read query!');
    }

    console.log('✅ Proof P3 PASSED: Index scan verified, no Seq Scan on holds.');
  } finally {
    await closePool();
  }
}

verifyExplainPlan().catch((err) => {
  console.error('Error verifying explain plan:', err);
  process.exit(1);
});
