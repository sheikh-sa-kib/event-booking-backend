import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    alter table bookings add column refund_ref text;

    -- Webhook idempotency: the provider's event id is the primary key, so a redelivery
    -- cannot be processed twice no matter how many API replicas receive it.
    create table payment_events (
      id           text primary key,
      type         text not null,
      booking_id   uuid,
      payload      jsonb not null,
      outcome      text not null,
      received_at  timestamptz not null default now()
    );

    create table waitlist_entries (
      event_id    uuid not null references events(id) on delete cascade,
      user_id     uuid not null references users(id)  on delete cascade,
      created_at  timestamptz not null default now(),
      notified_at timestamptz,
      primary key (event_id, user_id)
    );
    create index waitlist_queue_idx on waitlist_entries (event_id, created_at) where notified_at is null;

    alter table ledger drop constraint ledger_kind_check;
    alter table ledger add constraint ledger_kind_check check (kind in (
      'hold_created','hold_released','hold_expired','hold_converted',
      'booking_pending','booking_confirmed','booking_cancelled',
      'payment_failed','payment_succeeded','seat_oversold_detected',
      'payment_refunded','waitlist_notified'
    ));
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    alter table ledger drop constraint ledger_kind_check;
    alter table ledger add constraint ledger_kind_check check (kind in (
      'hold_created','hold_released','hold_expired','hold_converted',
      'booking_pending','booking_confirmed','booking_cancelled',
      'payment_failed','payment_succeeded','seat_oversold_detected'
    ));
    drop table if exists waitlist_entries;
    drop table if exists payment_events;
    alter table bookings drop column if exists refund_ref;
  `);
}
