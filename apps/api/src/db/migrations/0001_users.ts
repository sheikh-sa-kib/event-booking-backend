import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table users (
      id             uuid primary key default uuidv7(),
      email          citext not null,
      name           text not null check (length(btrim(name)) between 1 and 120),
      password_hash  text not null,
      role           text not null default 'buyer'
                       check (role in ('buyer','organizer','admin')),
      created_at     timestamptz not null default now(),
      updated_at     timestamptz not null default now()
    );

    create unique index users_email_key on users (email);

    create trigger users_set_updated_at
      before update on users
      for each row execute function set_updated_at();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop table if exists users cascade;
  `);
}
