import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table idempotency_keys (
      key             uuid primary key,
      user_id         uuid references users(id) on delete cascade,
      fingerprint     text not null,
      status          text not null default 'in_progress'
                        check (status in ('in_progress','completed')),
      response_status smallint,
      response_body   jsonb,
      created_at      timestamptz not null default now(),
      completed_at    timestamptz,

      constraint idem_completed_has_response check (
        (status = 'completed' and response_status is not null) or status = 'in_progress'
      )
    );

    create index idem_cleanup_idx on idempotency_keys (created_at);
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop table if exists idempotency_keys cascade;
  `);
}
