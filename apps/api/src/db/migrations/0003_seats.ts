import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table seats (
      id           uuid primary key default uuidv7(),
      event_id     uuid not null references events(id) on delete cascade,
      section      text not null default 'stalls',
      row_label    text not null,
      seat_number  smallint not null check (seat_number > 0),
      label        text generated always as (row_label || '-' || seat_number) stored,
      price_cents  integer not null check (price_cents >= 0),
      version      integer not null default 0,
      created_at   timestamptz not null default now(),

      constraint seats_unique_in_event unique (event_id, section, row_label, seat_number)
    );

    create index seats_event_id_idx on seats (event_id);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop table if exists seats cascade;
  `);
}
