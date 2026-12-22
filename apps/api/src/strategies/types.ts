import type { PoolClient } from 'pg';

export interface AcquireInput {
  userId: string;
  eventId: string;
  seatIds: string[];
  ttlMinutes: number;
  holdGroupId?: string;
}

export interface AcquireResult {
  holdGroupId: string;
  seatIds: string[];
  expiresAt: Date;
}

export interface LockStrategy {
  readonly name: 'naive' | 'pessimistic' | 'optimistic' | 'constraint';
  acquire(client: PoolClient, input: AcquireInput): Promise<AcquireResult>;
}
