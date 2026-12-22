import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table notifications (
      id         uuid primary key default uuidv7(),
      user_id    uuid not null references users(id) on delete cascade,
      kind       text not null,
      payload    jsonb not null default '{}'::jsonb,
      sent_at    timestamptz,
      created_at timestamptz not null default now()
    );

    create index notifications_user_idx on notifications (user_id, created_at desc);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop table if exists notifications cascade;
  `);
}
