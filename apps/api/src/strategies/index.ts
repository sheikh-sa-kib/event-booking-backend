import type { LockStrategy } from './types.js';
import { constraintStrategy } from './constraint.js';
import { pessimisticStrategy } from './pessimistic.js';
import { optimisticStrategy } from './optimistic.js';
import { naiveStrategy } from './naive.js';
import { cfg } from '../config.js';
import { getPool } from '../db/pool.js';

export * from './types.js';
export { constraintStrategy } from './constraint.js';
export { pessimisticStrategy } from './pessimistic.js';
export { optimisticStrategy } from './optimistic.js';
export { naiveStrategy } from './naive.js';

const strategies: Record<string, LockStrategy> = {
  constraint: constraintStrategy,
  pessimistic: pessimisticStrategy,
  optimistic: optimisticStrategy,
  naive: naiveStrategy,
};

let activeStrategyName: string = cfg.LOCK_STRATEGY || 'constraint';

export function getStrategy(name?: string): LockStrategy {
  const target = name ?? activeStrategyName;
  const strategy = strategies[target];
  if (!strategy) {
    throw new Error(`Unknown lock strategy: ${target}. Supported: constraint, pessimistic, optimistic, naive`);
  }
  return strategy;
}

export async function setStrategy(name: string): Promise<void> {
  const strategy = strategies[name];
  if (!strategy) {
    throw new Error(`Unknown lock strategy: ${name}`);
  }

  activeStrategyName = name;

  if (name === 'naive') {
    console.warn(
      '⚠️  [SECURITY/DATA WARNING] Naive strategy activated. Database constraints will be bypassed to demonstrate race conditions.'
    );
    try {
      const pool = getPool();
      await pool.query(`DROP INDEX IF EXISTS holds_one_live_per_seat;`);
    } catch {
      // Ignore if in test mock
    }
  } else {
    // Ensure the partial unique index is present for correct strategies
    try {
      const pool = getPool();
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS holds_one_live_per_seat
        ON holds (seat_id)
        WHERE status IN ('active', 'converting');
      `);
    } catch {
      // Ignore if in test mock
    }
  }
}

// Log warning at boot if naive strategy is configured
if (activeStrategyName === 'naive') {
  console.warn(
    '⚠️  [BOOT WARNING] LOCK_STRATEGY=naive is set! This strategy has no concurrency safety and will oversell.'
  );
}
