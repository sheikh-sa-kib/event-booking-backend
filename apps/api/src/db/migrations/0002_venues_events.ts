import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table venues (
      id         uuid primary key default uuidv7(),
      name       text not null,
      city       text not null,
      timezone   text not null default 'Asia/Dhaka',
      created_at timestamptz not null default now()
    );

    create table events (
      id            uuid primary key default uuidv7(),
      venue_id      uuid not null references venues(id) on delete restrict,
      slug          text not null,
      title         text not null check (length(btrim(title)) between 1 and 160),
      description   text,
      starts_at     timestamptz not null,
      doors_at      timestamptz,
      status        text not null default 'on_sale'
                      check (status in ('draft','on_sale','paused','cancelled','completed')),
      created_at    timestamptz not null default now(),
      updated_at    timestamptz not null default now(),
      constraint events_doors_before_start check (doors_at is null or doors_at <= starts_at)
    );

    create unique index events_slug_key on events (slug);
    create index events_venue_id_idx    on events (venue_id);
    create index events_browse_idx      on events (starts_at) where status = 'on_sale';

    create trigger events_set_updated_at
      before update on events
      for each row execute function set_updated_at();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop table if exists events cascade;
    drop table if exists venues cascade;
  `);
}
