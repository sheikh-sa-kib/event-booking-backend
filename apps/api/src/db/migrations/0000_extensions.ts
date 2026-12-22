import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create extension if not exists citext;
    create extension if not exists btree_gist;

    create or replace function uuid_generate_v7() returns uuid as $$
      select encode(
        set_bit(set_bit(overlay(uuid_send(gen_random_uuid())
          placing substring(int8send(floor(extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
          from 1 for 6), 52, 1), 53, 1), 'hex')::uuid;
    $$ language sql volatile;

    -- Generic updated_at function for timestamp tracking
    create or replace function set_updated_at() returns trigger
    language plpgsql as $$
    begin
      new.updated_at = now();
      return new;
    end $$;
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop function if exists set_updated_at();
    drop function if exists uuid_generate_v7();
    drop extension if exists btree_gist;
    drop extension if exists citext;
  `);
}
