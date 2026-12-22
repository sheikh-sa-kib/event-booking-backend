import type { MigrationBuilder } from 'node-pg-migrate';

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    do $$
    declare
      required_indexes text[] := array[
        'holds_one_live_per_seat',
        'holds_reaper_idx',
        'holds_user_live_idx',
        'holds_group_idx',
        'seats_event_id_idx',
        'seats_unique_in_event',
        'booking_seats_seat_idx',
        'booking_seats_one_live_per_seat',
        'events_browse_idx',
        'bookings_reference_key',
        'bookings_user_idx',
        'idem_cleanup_idx',
        'ledger_seat_time_idx'
      ];
      idx text;
      found boolean;
    begin
      foreach idx in array required_indexes loop
        select exists (
          select 1 from pg_indexes where indexname = idx
        ) into found;
        if not found then
          raise exception 'Required index "%" is missing from the schema', idx;
        end if;
      end loop;
    end $$;
  `);
}

export async function down(_pgm: MigrationBuilder): Promise<void> {
  // No-op check assertion
}
