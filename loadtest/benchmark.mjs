// Run with: npx tsx loadtest/benchmark.mjs  (imports the API's TypeScript sources; seatlock-shared ships TS)
import pg from 'pg';
import { seedLab, LAB_EVENT_ID, LAB_SEAT_ID } from '../apps/api/src/db/seedLab.js';
import { setStrategy } from '../apps/api/src/strategies/index.js';
import { holdService } from '../apps/api/src/services/hold.service.js';
import { metrics } from '../apps/api/src/services/metrics.service.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: 'postgresql://seatlock:seatlock@localhost:5433/seatlock' });

async function runBenchmark(strategy, concurrency) {
  // 1. Reset lab and set strategy
  await seedLab();
  await setStrategy(strategy);

  // Grab initial metrics
  const initialRetries = metrics.optimistic_retries_total;
  const initialDeadlocks = metrics.deadlocks_total;

  // 2. Fetch test users
  const userRes = await pool.query('SELECT id FROM users LIMIT 500');
  const users = userRes.rows.map((r) => r.id);
  const fallbackUserId = '0191eb70-1111-7000-8000-000000000001';

  let granted = 0;
  let conflicts = 0;
  let errors = 0;
  const latencies = [];

  const tStart = Date.now();

  // 3. Fire concurrent requests
  const promises = Array.from({ length: concurrency }).map(async (_, i) => {
    const userId = users[i % users.length] || fallbackUserId;
    const t0 = Date.now();

    try {
      await holdService.createHold(
        userId,
        {
          eventId: LAB_EVENT_ID,
          seatIds: [LAB_SEAT_ID],
        },
        `bench_${strategy}_${concurrency}_${i}`
      );
      granted++;
    } catch (err) {
      if (err.httpStatus === 409) {
        conflicts++;
      } else {
        errors++;
      }
    } finally {
      latencies.push(Date.now() - t0);
    }
  });

  await Promise.all(promises);
  const totalDuration = Date.now() - tStart;

  // Calculate percentiles
  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.50)] ?? 0;
  const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
  const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? 0;

  // 4. Verify oversell via SQL
  const oversellRes = await pool.query(`
    SELECT COALESCE(SUM(live_holds - 1), 0)::int AS oversell_count
    FROM (
      SELECT seat_id, COUNT(*) AS live_holds
      FROM holds
      WHERE seat_id = $1 AND status IN ('active', 'converting')
      GROUP BY seat_id
      HAVING COUNT(*) > 1
    ) sub;
  `, [LAB_SEAT_ID]);

  const oversell = oversellRes.rows[0]?.oversell_count ?? 0;
  const retries = metrics.optimistic_retries_total - initialRetries;
  const deadlocks = metrics.deadlocks_total - initialDeadlocks;

  return {
    strategy,
    concurrency,
    granted,
    conflicts,
    errors,
    oversell,
    p50,
    p95,
    p99,
    retries,
    deadlocks,
    durationMs: totalDuration,
  };
}

async function main() {
  const targetStrategy = process.argv[2];
  const targetConcurrency = process.argv[3] ? parseInt(process.argv[3], 10) : null;

  const strategies = targetStrategy ? [targetStrategy] : ['naive', 'pessimistic', 'optimistic', 'constraint'];
  const concurrencies = targetConcurrency ? [targetConcurrency] : [50, 200, 500];

  console.log('='.repeat(100));
  console.log(`🚀 RUNNING SEATLOCK BENCHMARK MATRIX (Strategies: ${strategies.join(', ')} | Concurrency: ${concurrencies.join(', ')})`);
  console.log('='.repeat(100));

  const results = [];

  for (const strat of strategies) {
    for (const conc of concurrencies) {
      process.stdout.write(`Benchmarking [${strat.padEnd(11)}] @ ${String(conc).padStart(3)} VUs... `);
      const res = await runBenchmark(strat, conc);
      console.log(
        `Granted: ${res.granted} | Conflicts: ${res.conflicts} | Errors: ${res.errors} | OVERSELL: ${res.oversell} | p50: ${res.p50}ms | p95: ${res.p95}ms | p99: ${res.p99}ms | Retries: ${res.retries}`
      );
      results.push(res);
    }
  }

  console.log('\n' + '='.repeat(100));
  console.log('📊 BENCHMARK RESULTS TABLE');
  console.log('='.repeat(100));
  console.log('| Strategy    | Conc. | Granted | Conflicts | 5xx | Oversell | p50 (ms) | p95 (ms) | p99 (ms) | Retries | Deadlocks |');
  console.log('|-------------|-------|---------|-----------|-----|----------|----------|----------|----------|---------|-----------|');
  for (const r of results) {
    const strat = r.strategy.padEnd(11);
    const conc = String(r.concurrency).padStart(5);
    const g = String(r.granted).padStart(7);
    const c = String(r.conflicts).padStart(9);
    const err = String(r.errors).padStart(3);
    const os = String(r.oversell).padStart(8);
    const p50 = String(r.p50).padStart(8);
    const p95 = String(r.p95).padStart(8);
    const p99 = String(r.p99).padStart(8);
    const ret = r.strategy === 'optimistic' ? String(r.retries).padStart(7) : '      —';
    const dl = String(r.deadlocks).padStart(9);
    console.log(`| ${strat} | ${conc} | ${g} | ${c} | ${err} | ${os} | ${p50} | ${p95} | ${p99} | ${ret} | ${dl} |`);
  }
  await seedLab();
  await setStrategy('constraint');
  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
