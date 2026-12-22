import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table bookings (
      id             uuid primary key default uuidv7(),
      reference      text not null,
      user_id        uuid not null references users(id) on delete restrict,
      event_id       uuid not null references events(id) on delete restrict,
      hold_group_id  uuid,
      status         text not null default 'pending'
                       check (status in ('pending','confirmed','failed','cancelled','abandoned')),
      total_cents    integer not null check (total_cents >= 0),
      currency       char(3) not null default 'BDT',
      payment_ref    text,
      failure_reason text,
      created_at     timestamptz not null default now(),
      paid_at        timestamptz,
      cancelled_at   timestamptz,

      constraint bookings_paid_when_confirmed check (
        (status = 'confirmed' and paid_at is not null and payment_ref is not null)
        or (status <> 'confirmed')
      )
    );

    create unique index bookings_reference_key on bookings (reference);
    create index bookings_user_idx  on bookings (user_id, created_at desc);
    create index bookings_event_idx on bookings (event_id) where status in ('pending','confirmed');

    create or replace function forbid_delete_sold_event() returns trigger
    language plpgsql as $$
    begin
      if exists (select 1 from bookings b where b.event_id = old.id and b.status in ('pending','confirmed')) then
        raise exception 'event % has live bookings and cannot be deleted', old.id
          using errcode = 'restrict_violation';
      end if;
      return old;
    end $$;

    create trigger events_no_delete_with_sales before delete on events
      for each row execute function forbid_delete_sold_event();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop trigger if exists events_no_delete_with_sales on events;
    drop function if exists forbid_delete_sold_event();
    drop table if exists bookings cascade;
  `);
}
