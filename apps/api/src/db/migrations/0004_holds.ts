import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table holds (
      id             uuid primary key default uuidv7(),
      hold_group_id  uuid not null,
      seat_id        uuid not null references seats(id) on delete cascade,
      event_id       uuid not null references events(id) on delete cascade,
      user_id        uuid not null references users(id) on delete restrict,
      status         text not null default 'active'
                       check (status in ('active','converting','converted','released','expired')),
      expires_at     timestamptz not null,
      created_at     timestamptz not null default now(),
      released_at    timestamptz,

      constraint holds_expiry_after_creation check (expires_at > created_at),
      constraint holds_released_when_terminal check (
        (status in ('active','converting') and released_at is null)
        or (status in ('converted','released','expired') and released_at is not null)
      )
    );

    create unique index holds_one_live_per_seat
      on holds (seat_id)
      where status in ('active','converting');

    create index holds_group_idx     on holds (hold_group_id);
    create index holds_user_live_idx on holds (user_id, event_id)
      where status in ('active','converting');
    create index holds_reaper_idx    on holds (expires_at)
      where status in ('active','converting');
    create index holds_event_id_idx  on holds (event_id);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop table if exists holds cascade;
  `);
}
