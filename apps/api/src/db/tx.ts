import type { PoolClient } from 'pg';
import { getPool } from './pool.js';

export interface TransactionOptions {
  isolation?: 'read committed' | 'repeatable read' | 'serializable';
}

/**
 * Universal database transaction runner per TechSpec §9 and Tracker.md T4.6.
 * Guarantees statement_timeout = 5s and lock_timeout = 3s so locks never hang indefinitely.
 * Non-DB awaits (such as external HTTP payment calls) are strictly forbidden inside this callback.
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  opts: TransactionOptions = {}
): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    if (opts.isolation) {
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${opts.isolation}`);
    }
    // Never wait forever on a lock or statement
    await client.query(`SET LOCAL statement_timeout = '5s'`);
    await client.query(`SET LOCAL lock_timeout = '3s'`);

    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
