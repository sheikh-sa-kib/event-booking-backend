import crypto from 'node:crypto';

export interface ChargeInput {
  bookingId: string;
  amountCents: number;
  idempotencyKey: string;
}

export interface ChargeResult {
  ok: boolean;
  paymentRef?: string;
  failureReason?: string;
  processedAt: string;
}

/**
 * Seedable pseudo-random number generator (Mulberry32) for deterministic tests.
 */
function createPrng(seed: number) {
  let s = seed >>> 0;
  return function next(): number {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class PaymentService {
  private idempotencyStore = new Map<string, ChargeResult>();
  private failureRate: number = 0; // 0 = 0% failures, 1 = 100% failures
  private latencyMs: number = 0; // Default 0 for tests, configurable for demos
  private customPrng: (() => number) | null = null;

  constructor() {
    if (process.env.PAYMENT_FAILURE_RATE) {
      this.failureRate = parseFloat(process.env.PAYMENT_FAILURE_RATE);
    }
    if (process.env.PAYMENT_LATENCY_MS) {
      this.latencyMs = parseInt(process.env.PAYMENT_LATENCY_MS, 10);
    }
  }

  setFailureRate(rate: number): void {
    this.failureRate = Math.max(0, Math.min(1, rate));
  }

  setLatencyMs(ms: number): void {
    this.latencyMs = Math.max(0, ms);
  }

  setSeed(seed: number): void {
    this.customPrng = createPrng(seed);
  }

  reset(): void {
    this.idempotencyStore.clear();
    this.failureRate = 0;
    this.latencyMs = 0;
    this.customPrng = null;
  }

  private getRandom(): number {
    if (this.customPrng) {
      return this.customPrng();
    }
    return Math.random();
  }

  async charge(input: ChargeInput): Promise<ChargeResult> {
    // 1. Payment-level idempotency fast path
    const cached = this.idempotencyStore.get(input.idempotencyKey);
    if (cached) {
      return cached;
    }

    // 2. Simulated latency (with jitter if configured)
    if (this.latencyMs > 0) {
      const jitter = Math.floor((this.getRandom() - 0.5) * (this.latencyMs * 0.2));
      const delay = Math.max(10, this.latencyMs + jitter);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    // 3. Evaluate success / failure rate
    const rand = this.getRandom();
    const shouldFail = rand < this.failureRate;

    let result: ChargeResult;
    if (shouldFail) {
      result = {
        ok: false,
        failureReason: 'insufficient_funds_or_card_declined',
        processedAt: new Date().toISOString(),
      };
    } else {
      const pRef = `ch_${crypto.randomBytes(12).toString('hex')}`;
      result = {
        ok: true,
        paymentRef: pRef,
        processedAt: new Date().toISOString(),
      };
    }

    // Store in payment provider's idempotency cache
    this.idempotencyStore.set(input.idempotencyKey, result);
    if (result.ok && result.paymentRef) {
      this.deliverWebhook('payment.succeeded', {
        bookingId: input.bookingId,
        paymentRef: result.paymentRef,
        amountCents: input.amountCents,
      });
    }
    return result;
  }

  /** Refunds never fail in the mock; the idempotency key makes a retried refund return the same ref. */
  async refund(input: { paymentRef: string; idempotencyKey: string }): Promise<ChargeResult> {
    const cached = this.idempotencyStore.get(input.idempotencyKey);
    if (cached) return cached;
    const result: ChargeResult = {
      ok: true,
      paymentRef: `re_${crypto.createHash('sha256').update(input.paymentRef).digest('hex').slice(0, 24)}`,
      processedAt: new Date().toISOString(),
    };
    this.idempotencyStore.set(input.idempotencyKey, result);
    return result;
  }

  /** Stripe-style header: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`. */
  sign(body: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
    const mac = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
    return `t=${timestamp},v1=${mac}`;
  }

  verify(body: string, header: string | undefined, secret: string, toleranceSec = 300): boolean {
    const parts = Object.fromEntries((header ?? '').split(',').map((kv) => kv.split('=') as [string, string]));
    const t = Number(parts.t);
    if (!parts.v1 || !Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
    const expected = Buffer.from(this.sign(body, secret, t).split('v1=')[1] ?? '', 'hex');
    const given = Buffer.from(parts.v1, 'hex');
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }

  /** Fire-and-forget, like a real provider: the API must not depend on it arriving. */
  private deliverWebhook(type: string, data: Record<string, unknown>): void {
    const url = process.env.PAYMENT_WEBHOOK_URL;
    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (!url || !secret) return;
    const body = JSON.stringify({ id: `evt_${crypto.randomBytes(12).toString('hex')}`, type, data });
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-payment-signature': this.sign(body, secret) },
      body,
    }).catch(() => {});
  }
}

export const paymentService = new PaymentService();
