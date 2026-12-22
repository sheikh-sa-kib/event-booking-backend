import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table ledger (
      id            bigint generated always as identity primary key,
      occurred_at   timestamptz not null default now(),
      actor_user_id uuid references users(id) on delete set null,
      kind          text not null check (kind in (
                      'hold_created','hold_released','hold_expired','hold_converted',
                      'booking_pending','booking_confirmed','booking_cancelled',
                      'payment_failed','payment_succeeded','seat_oversold_detected'
                    )),
      event_id      uuid references events(id) on delete set null,
      seat_id       uuid references seats(id)  on delete set null,
      hold_id       uuid,
      booking_id    uuid,
      request_id    text,
      lock_strategy text,
      payload       jsonb not null default '{}'::jsonb
    );

    create index ledger_seat_time_idx on ledger (seat_id, occurred_at desc);
    create index ledger_kind_time_idx on ledger (kind, occurred_at desc);
    create index ledger_request_idx   on ledger (request_id);

    -- Append-only enforcement: no UPDATE and no DELETE allowed
    create rule ledger_no_update as on update to ledger do instead nothing;
    create rule ledger_no_delete as on delete to ledger do instead nothing;
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop rule if exists ledger_no_delete on ledger;
    drop rule if exists ledger_no_update on ledger;
    drop table if exists ledger cascade;
  `);
}
