import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    create table booking_seats (
      booking_id     uuid not null references bookings(id) on delete restrict,
      seat_id        uuid not null references seats(id)    on delete restrict,
      price_cents    integer not null check (price_cents >= 0),
      booking_status text not null default 'pending',
      primary key (booking_id, seat_id)
    );

    create index booking_seats_seat_idx on booking_seats (seat_id);

    alter table booking_seats
      add constraint booking_seats_one_live_per_seat
      exclude using gist (seat_id with =)
      where (booking_status in ('pending','confirmed'));

    create or replace function sync_booking_seat_status() returns trigger
    language plpgsql as $$
    begin
      update booking_seats set booking_status = new.status where booking_id = new.id;
      return new;
    end $$;

    create trigger bookings_status_sync
      after update of status on bookings
      for each row when (old.status is distinct from new.status)
      execute function sync_booking_seat_status();
  `);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    drop trigger if exists bookings_status_sync on bookings;
    drop function if exists sync_booking_seat_status();
    drop table if exists booking_seats cascade;
  `);
}
