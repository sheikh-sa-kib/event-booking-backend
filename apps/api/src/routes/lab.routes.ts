import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { cfg } from '../config.js';
import { AppError, ErrorCode } from 'seatlock-shared';
import { seedLab, LAB_EVENT_ID, LAB_SEAT_ID } from '../db/seedLab.js';
import { getStrategy, setStrategy } from '../strategies/index.js';
import { holdService } from '../services/hold.service.js';
import { getPool } from '../db/pool.js';
import { metrics } from '../services/metrics.service.js';

const router = Router();

// Double gate middleware
function gateLab(_req: Request, _res: Response, next: NextFunction) {
  if (cfg.NODE_ENV === 'production' || !cfg.LAB_ENABLED) {
    throw new AppError(ErrorCode.FORBIDDEN, 'Chaos Lab is disabled in production', 403);
  }
  next();
}

router.use(gateLab);

/**
 * POST /api/lab/reset
 * Resets "The Last Seat" lab event and seat to clean state.
 */
router.post('/reset', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await seedLab();
    res.json({ ok: true, message: 'Lab reset complete: 1 seat on sale' });
  } catch (err) {
    next(err);
  }
});

const stampedeSchema = z.object({
  strategy: z.enum(['naive', 'pessimistic', 'optimistic', 'constraint']),
  concurrency: z.coerce.number().int().min(1).max(500).default(50),
  seatsCount: z.coerce.number().int().min(1).max(5).default(1),
});

/**
 * POST /api/lab/stampede
 * Executes N concurrent hold requests against the lab seat,
 * streams real-time progress, and returns final verdict with oversell count.
 */
router.post('/stampede', async (req: Request, res: Response) => {
  const parseResult = stampedeSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: parseResult.error.flatten() });
    return;
  }

  const { strategy, concurrency } = parseResult.data;

  // Configure Server-Sent Events
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const sendEvent = (event: string, payload: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  sendEvent('status', { message: `Preparing lab environment for ${concurrency} contenders...` });

  const previousStrategy = getStrategy().name;
  try {
    // 1. Reset lab to clean initial state
    await seedLab();
    await setStrategy(strategy);

    sendEvent('status', { message: `Strategy set to [${strategy}]. Initiating stampede...` });

    const pool = getPool();
    const initialRetries = metrics.optimistic_retries_total;
    const initialDeadlocks = metrics.deadlocks_total;

    // Fetch lab users for contenders
    const userRes = await pool.query(`SELECT id FROM users LIMIT 100`);
    const users = userRes.rows.map((r: { id: string }) => r.id);
    const fallbackUserId = users[0] || '0191eb70-1111-7000-8000-000000000001';

    let granted = 0;
    let conflicts = 0;
    let errors = 0;
    const latencies: number[] = [];

    const startTime = Date.now();

    // 2. Fire N concurrent requests
    const tasks = Array.from({ length: concurrency }).map(async (_, idx) => {
      const uId = users[idx % users.length] || fallbackUserId;
      const t0 = Date.now();

      try {
        await holdService.createHold(
          uId,
          {
            eventId: LAB_EVENT_ID,
            seatIds: [LAB_SEAT_ID],
          },
          `lab_stampede_${idx}`
        );
        granted++;
      } catch (err: any) {
        if (err.httpStatus === 409) {
          conflicts++;
        } else {
          errors++;
        }
      } finally {
        latencies.push(Date.now() - t0);
      }
    });

    await Promise.all(tasks);
    const durationMs = Date.now() - startTime;

    // 3. Measure latency percentiles
    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] ?? 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? 0;
    const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? 0;

    // 4. Measure Database Oversell Invariant
    // Count active/converting holds on the single lab seat
    const checkRes = await pool.query(
      `
      SELECT COUNT(*)::int as count
      FROM holds
      WHERE seat_id = $1 AND status IN ('active', 'converting');
      `,
      [LAB_SEAT_ID]
    );

    const liveCount = checkRes.rows[0]?.count ?? 0;
    const oversell = Math.max(0, liveCount - 1);

    const retries = metrics.optimistic_retries_total - initialRetries;
    const deadlocks = metrics.deadlocks_total - initialDeadlocks;

    sendEvent('verdict', {
      strategy,
      concurrency,
      granted,
      conflicts,
      errors,
      oversell,
      p50Ms: p50,
      p95Ms: p95,
      p99Ms: p99,
      retries,
      deadlocks,
      durationMs,
    });

    res.end();
  } catch (err: any) {
    sendEvent('error', { message: err.message });
    res.end();
  } finally {
    // The strategy is process-global: restore it so one naive run doesn't leave the whole API
    // on naive with holds_one_live_per_seat dropped. Clear the lab seat first, or the index
    // rebuild fails on the duplicate holds a naive run leaves behind.
    await seedLab().catch(() => {});
    await setStrategy(previousStrategy);
  }
});

export const labRouter = router;
