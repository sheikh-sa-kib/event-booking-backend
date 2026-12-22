export type MetricName =
  | 'holds_created_total'
  | 'holds_conflict_total'
  | 'holds_expired_total'
  | 'optimistic_retries_total'
  | 'deadlocks_total'
  | 'idempotent_replays_total'
  | 'bookings_confirmed_total'
  | 'payment_failures_total'
  | 'bookings_cancelled_total';

class MetricsTracker {
  holds_created_total = 0;
  holds_conflict_total = 0;
  holds_expired_total = 0;
  optimistic_retries_total = 0;
  deadlocks_total = 0;
  idempotent_replays_total = 0;
  bookings_confirmed_total = 0;
  payment_failures_total = 0;
  bookings_cancelled_total = 0;

  inc(name: MetricName, count = 1): void {
    this[name] += count;
  }

  toPrometheus(): string {
    return [
      '# HELP holds_created_total Total holds created',
      '# TYPE holds_created_total counter',
      `holds_created_total ${this.holds_created_total}`,
      '# HELP holds_conflict_total Total hold conflicts (409)',
      '# TYPE holds_conflict_total counter',
      `holds_conflict_total ${this.holds_conflict_total}`,
      '# HELP holds_expired_total Total holds expired',
      '# TYPE holds_expired_total counter',
      `holds_expired_total ${this.holds_expired_total}`,
      '# HELP optimistic_retries_total Total retry attempts in optimistic strategy',
      '# TYPE optimistic_retries_total counter',
      `optimistic_retries_total ${this.optimistic_retries_total}`,
      '# HELP deadlocks_total Total deadlock exceptions encountered',
      '# TYPE deadlocks_total counter',
      `deadlocks_total ${this.deadlocks_total}`,
      '# HELP idempotent_replays_total Total idempotent cached replays served',
      '# TYPE idempotent_replays_total counter',
      `idempotent_replays_total ${this.idempotent_replays_total}`,
      '# HELP bookings_confirmed_total Total bookings successfully confirmed',
      '# TYPE bookings_confirmed_total counter',
      `bookings_confirmed_total ${this.bookings_confirmed_total}`,
      '# HELP payment_failures_total Total failed payment attempts',
      '# TYPE payment_failures_total counter',
      `payment_failures_total ${this.payment_failures_total}`,
    ].join('\n') + '\n';
  }
}

export const metrics = new MetricsTracker();
