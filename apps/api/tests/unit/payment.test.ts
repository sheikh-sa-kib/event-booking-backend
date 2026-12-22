import { describe, it, expect, beforeEach } from 'vitest';
import { paymentService } from '../../src/services/payment.service.js';

describe('Mock Payment Provider (Tracker.md T5.1)', () => {
  beforeEach(() => {
    paymentService.reset();
  });

  it('charges successfully with valid input', async () => {
    const res = await paymentService.charge({
      bookingId: '0191eb70-0000-7000-8000-000000000001',
      amountCents: 5000,
      idempotencyKey: 'idem-key-1',
    });

    expect(res.ok).toBe(true);
    expect(res.paymentRef).toMatch(/^ch_[a-f0-9]{24}$/);
    expect(res.failureReason).toBeUndefined();
  });

  it('provides strict payment-level idempotency on replayed keys', async () => {
    const res1 = await paymentService.charge({
      bookingId: '0191eb70-0000-7000-8000-000000000001',
      amountCents: 5000,
      idempotencyKey: 'idem-key-replayed',
    });

    const res2 = await paymentService.charge({
      bookingId: '0191eb70-0000-7000-8000-000000000001',
      amountCents: 5000,
      idempotencyKey: 'idem-key-replayed',
    });

    expect(res1).toEqual(res2);
    expect(res1.paymentRef).toBe(res2.paymentRef);
  });

  it('declines charges deterministically with seeded RNG and failure rate', async () => {
    paymentService.setFailureRate(1.0); // 100% failure
    const resFail = await paymentService.charge({
      bookingId: '0191eb70-0000-7000-8000-000000000002',
      amountCents: 5000,
      idempotencyKey: 'idem-key-fail',
    });

    expect(resFail.ok).toBe(false);
    expect(resFail.paymentRef).toBeUndefined();
    expect(resFail.failureReason).toBe('insufficient_funds_or_card_declined');

    // Deterministic sequence with seed
    paymentService.setFailureRate(0.5);
    paymentService.setSeed(42);

    const charge1 = await paymentService.charge({
      bookingId: '0191eb70-0000-7000-8000-000000000003',
      amountCents: 5000,
      idempotencyKey: 'seed-test-1',
    });

    paymentService.setSeed(42);
    paymentService.reset();
    paymentService.setFailureRate(0.5);
    paymentService.setSeed(42);

    const charge2 = await paymentService.charge({
      bookingId: '0191eb70-0000-7000-8000-000000000003',
      amountCents: 5000,
      idempotencyKey: 'seed-test-2',
    });

    expect(charge1.ok).toBe(charge2.ok);
  });
});
