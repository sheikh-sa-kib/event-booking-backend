// Run with: npx tsx loadtest/lock_timeout_experiment.mjs  (imports the API's TypeScript sources; seatlock-shared ships TS)
import pg from 'pg';
import { seedLab, LAB_EVENT_ID, LAB_SEAT_ID } from '../apps/api/src/db/seedLab.js';
import { setStrategy } from '../apps/api/src/strategies/index.js';
import { getPool } from '../apps/api/src/db/pool.js';
import { withTransaction } from '../apps/api/src/db/tx.js';
import { AppError, ErrorCode } from 'seatlock-shared';

const { Pool } = pg;
const pool = new Pool({ connectionString: 'postgresql://seatlock:seatlock@localhost:5433/seatlock' });

async function runContendersWithTimeout(lockTimeoutSetting, concurrency = 500) {
  await seedLab();
  await setStrategy('pessimistic');

  const userRes = await pool.query('SELECT id FROM users LIMIT 500');
  const users = userRes.rows.map((r) => r.id);
  const fallbackUserId = '0191eb70-1111-7000-8000-000000000001';

  let granted = 0;
  let lockTimeouts = 0;
  let seatUnavailableConflicts = 0;
  let otherErrors = 0;
  const latencies = [];

  const tStart = Date.now();

  const promises = Array.from({ length: concurrency }).map(async (_, i) => {
    const userId = users[i % users.length] || fallbackUserId;
    const t0 = Date.now();

    try {
      await withTransaction(async (client) => {
        // Override lock_timeout for this experiment
        await client.query(`SET LOCAL lock_timeout = '${lockTimeoutSetting}'`);

        // Attempt row lock
        await client.query(
          `SELECT id FROM seats WHERE id = $1 FOR UPDATE`,
          [LAB_SEAT_ID]
        );

        // Check availability
        const avail = await client.query(
          `SELECT id FROM holds WHERE seat_id = $1 AND status IN ('active', 'converting') AND expires_at > now()`,
          [LAB_SEAT_ID]
        );

        if (avail.rows.length > 0) {
          throw new AppError(ErrorCode.SEAT_UNAVAILABLE, 'Seat unavailable', 409);
        }

        // Place hold
        await client.query(
          `INSERT INTO holds (id, hold_group_id, seat_id, user_id, event_id, status, expires_at)
           VALUES (uuid_generate_v7(), uuid_generate_v7(), $1, $2, $3, 'active', now() + interval '10 minutes')`,
          [LAB_SEAT_ID, userId, LAB_EVENT_ID]
        );
      });
      granted++;
    } catch (err) {
      if (err.code === '55P03') {
        lockTimeouts++;
      } else if (err.httpStatus === 409 || err.code === 'SEAT_UNAVAILABLE') {
        seatUnavailableConflicts++;
      } else {
        otherErrors++;
      }
    } finally {
      latencies.push(Date.now() - t0);
    }
  });

  await Promise.all(promises);
  const totalDuration = Date.now() - tStart;

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.50)] ?? 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? 0;
  const max = latencies[latencies.length - 1] ?? 0;

  return {
    lockTimeoutSetting,
    concurrency,
    granted,
    seatUnavailableConflicts,
    lockTimeouts,
    otherErrors,
    totalDuration,
    p50,
    p95,
    p99,
    max,
  };
}

async function main() {
  console.log('='.repeat(80));
  console.log('🔬 EXPERIMENT: Pessimistic Locking with lock_timeout = 3s vs lock_timeout = 0 (off)');
  console.log('='.repeat(80));

  console.log('Running 500 VUs with lock_timeout = 3s (default safety guard)...');
  const resWithTimeout = await runContendersWithTimeout('3s', 500);
  console.log('Results with lock_timeout = 3s:', resWithTimeout);

  console.log('\nRunning 500 VUs with lock_timeout = 0 (unbounded wait)...');
  const resWithoutTimeout = await runContendersWithTimeout('0', 500);
  console.log('Results with lock_timeout = 0:', resWithoutTimeout);

  console.log('\n' + '='.repeat(80));
  console.log('Comparison:');
  console.log(`Setting: 3s  -> Duration: ${resWithTimeout.totalDuration}ms | p99: ${resWithTimeout.p99}ms | Max: ${resWithTimeout.max}ms | LockTimeouts (55P03): ${resWithTimeout.lockTimeouts}`);
  console.log(`Setting: 0   -> Duration: ${resWithoutTimeout.totalDuration}ms | p99: ${resWithoutTimeout.p99}ms | Max: ${resWithoutTimeout.max}ms | LockTimeouts (55P03): ${resWithoutTimeout.lockTimeouts}`);
  console.log('='.repeat(80));

  await seedLab();
  await setStrategy('constraint');
  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
