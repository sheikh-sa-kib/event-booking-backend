import type { PoolClient } from 'pg';
import { getPool } from '../db/pool.js';

export interface IdempotencyKeyRecord {
  key: string;
  user_id: string | null;
  fingerprint: string;
  status: 'in_progress' | 'completed';
  response_status: number | null;
  response_body: unknown;
  created_at: string;
  completed_at: string | null;
}

export const idempotencyRepo = {
  async claim(
    client: PoolClient,
    key: string,
    userId: string | null,
    fingerprint: string
  ): Promise<boolean> {
    const res = await client.query(
      `
      INSERT INTO idempotency_keys (key, user_id, fingerprint, status)
      VALUES ($1, $2, $3, 'in_progress')
      ON CONFLICT (key) DO NOTHING
      RETURNING key;
    `,
      [key, userId, fingerprint]
    );
    return res.rows.length > 0;
  },

  async findForUpdate(
    client: PoolClient,
    key: string
  ): Promise<IdempotencyKeyRecord | null> {
    const res = await client.query(
      `
      SELECT key, user_id, fingerprint, status, response_status, response_body, created_at, completed_at
      FROM idempotency_keys
      WHERE key = $1
      FOR UPDATE;
    `,
      [key]
    );
    return (res.rows[0] as IdempotencyKeyRecord) ?? null;
  },

  async markCompleted(
    key: string,
    responseStatus: number,
    responseBody: unknown
  ): Promise<void> {
    const pool = getPool();
    await pool.query(
      `
      UPDATE idempotency_keys
      SET status = 'completed',
          response_status = $2,
          response_body = $3,
          completed_at = now()
      WHERE key = $1;
    `,
      [key, responseStatus, JSON.stringify(responseBody)]
    );
  },

  async delete(key: string): Promise<void> {
    const pool = getPool();
    await pool.query(`DELETE FROM idempotency_keys WHERE key = $1;`, [key]);
  },
};
