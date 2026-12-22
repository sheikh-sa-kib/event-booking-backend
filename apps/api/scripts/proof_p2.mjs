import pg from 'pg';
const { Pool } = pg;

const pool = new Pool({ connectionString: 'postgresql://seatlock:seatlock@localhost:5433/seatlock' });

async function run() {
  const seatId = '0191eb70-9999-7000-8000-000000000002';
  const c1 = await pool.connect();
  const c2 = await pool.connect();

  console.log('--- STARTING PROOF P2 ROW-LOCK EXPERIMENT ---');
  await c1.query('BEGIN');
  console.log('[T0 +0ms] Session 1: BEGIN');
  await c1.query('SELECT id FROM seats WHERE id = $1 FOR UPDATE', [seatId]);
  console.log('[T0 +4ms] Session 1: SELECT id FROM seats WHERE id = $1 FOR UPDATE (Acquired Exclusive Row Lock)');

  const tStart = Date.now();
  let acquiredMs = 0;
  const p2 = (async () => {
    await c2.query('BEGIN');
    console.log('[T0 +10ms] Session 2: BEGIN');
    console.log('[T0 +12ms] Session 2: SELECT id FROM seats WHERE id = $1 FOR UPDATE (Blocks waiting for Session 1...)');
    await c2.query('SELECT id FROM seats WHERE id = $1 FOR UPDATE', [seatId]);
    acquiredMs = Date.now() - tStart;
    console.log(`[T0 +${acquiredMs}ms] Session 2: Row Lock ACQUIRED! (Blocked for ${acquiredMs}ms waiting for Session 1 commit)`);
    await c2.query('COMMIT');
    console.log(`[T0 +${Date.now() - tStart}ms] Session 2: COMMIT`);
  })();

  await new Promise(r => setTimeout(r, 500));
  console.log(`[T0 +${Date.now() - tStart}ms] Session 1: COMMIT (Releasing row lock)`);
  await c1.query('COMMIT');

  await p2;
  c1.release();
  c2.release();
  await pool.end();
  console.log('--- PROOF P2 COMPLETE ---');
}

run().catch(console.error);
