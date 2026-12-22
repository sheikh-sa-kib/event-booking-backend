import argon2 from 'argon2';
import { getPool, closePool } from './pool.js';

export async function seed(): Promise<void> {
  const pool = getPool();
  console.log('🌱 Starting idempotent seed...');

  const passwordHash = await argon2.hash(process.env.SEED_PASSWORD ?? 'demo-password-123', {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Clean existing seed data. TRUNCATE, not DELETE: the ledger's no-update/no-delete
    // rules turn DELETE into a no-op and make the FK "on delete set null" actions from
    // seats/events/users fail, so a DELETE-based reset breaks on every re-run.
    await client.query(`
      TRUNCATE waitlist_entries, payment_events, notifications, ledger, idempotency_keys, booking_seats, bookings,
               holds, seats, events, venues, users;
    `);

    // 2. Users
    const demoUserId = '0191eb70-1111-7000-8000-000000000001';
    const organizerId = '0191eb70-1111-7000-8000-000000000002';

    await client.query(
      `
      INSERT INTO users (id, email, name, password_hash, role)
      VALUES
        ($1, 'demo@seatlock.test', 'Rafi Ahmed', $2, 'buyer'),
        ($3, 'organizer@seatlock.test', 'Nadia Islam', $2, 'organizer')
    `,
      [demoUserId, passwordHash, organizerId]
    );

    // 20 buyers
    const buyerIds: string[] = [];
    for (let i = 1; i <= 20; i++) {
      const bId = `0191eb70-1111-7000-8000-${String(i + 10).padStart(12, '0')}`;
      buyerIds.push(bId);
      await client.query(
        `INSERT INTO users (id, email, name, password_hash, role)
         VALUES ($1, $2, $3, $4, 'buyer')`,
        [bId, `buyer${i}@seatlock.test`, `Buyer ${i}`, passwordHash]
      );
    }

    // 3. Venues
    const venue1Id = '0191eb70-2222-7000-8000-000000000001';
    const venue2Id = '0191eb70-2222-7000-8000-000000000002';
    const venue3Id = '0191eb70-2222-7000-8000-000000000003';

    await client.query(`
      INSERT INTO venues (id, name, city, timezone)
      VALUES
        ('${venue1Id}', 'Karim Hall', 'Dhaka', 'Asia/Dhaka'),
        ('${venue2Id}', 'Chhayanaut Auditorium', 'Dhaka', 'Asia/Dhaka'),
        ('${venue3Id}', 'Shilpakala National Theatre', 'Dhaka', 'Asia/Dhaka')
    `);

    // 4. Events: 12 events (8 upcoming, 2 past, 1 sold out, 1 paused)
    const featuredEventId = '0191eb70-3333-7000-8000-000000000001';
    const eventsData = [
      {
        id: featuredEventId,
        venueId: venue1Id,
        slug: 'midnight-jazz-karim-hall',
        title: 'Midnight Jazz at Karim Hall',
        description: 'An intimate evening of improvisational jazz with classical acoustic brass ensemble.',
        startsAtOffset: '5 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000002',
        venueId: venue1Id,
        slug: 'beethoven-symphony-seven',
        title: 'Beethoven Symphony No. 7 in A Major',
        description: 'Full orchestra performance conducted by Maestro Rahman.',
        startsAtOffset: '12 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000003',
        venueId: venue2Id,
        slug: 'tagore-songbook-ensemble',
        title: 'The Tagore Songbook: Reimagined',
        description: 'Acoustic vocal harmonies exploring rare monsoon compositions.',
        startsAtOffset: '18 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000004',
        venueId: venue2Id,
        slug: 'monsoon-raga-night',
        title: 'Monsoon Ragas: Midnight Sitar',
        description: 'Deep nocturnal ragas echoing through candlelit arches.',
        startsAtOffset: '24 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000005',
        venueId: venue3Id,
        slug: 'hamlet-bengali-adaptation',
        title: 'Hamlet: A Tragedy in Two Acts',
        description: 'Contemporary Bengali adaptation by Nagorik Natya Sampradaya.',
        startsAtOffset: '30 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000006',
        venueId: venue3Id,
        slug: 'contemporary-fusion-dialogue',
        title: 'Eastern Strings & Western Percussion',
        description: 'Cross-cultural dialogues between sarod and flamenco percussion.',
        startsAtOffset: '36 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000007',
        venueId: venue1Id,
        slug: 'chamber-brass-quartet',
        title: 'Karim Hall Chamber Brass Series',
        description: 'Baroque fanfares to 20th century brass masterworks.',
        startsAtOffset: '42 days',
        status: 'on_sale',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000008',
        venueId: venue2Id,
        slug: 'sufi-nocturne-chayanaut',
        title: 'Sufi Nocturne: Poetry and Harmonium',
        description: 'Transcendental mystical verses set to modal drones.',
        startsAtOffset: '48 days',
        status: 'on_sale',
      },
      // 2 Past
      {
        id: '0191eb70-3333-7000-8000-000000000009',
        venueId: venue1Id,
        slug: 'autumn-choral-solstice-past',
        title: 'Autumn Choral Solstice (Past)',
        description: 'Archived concert recording from opening week.',
        startsAtOffset: '-10 days',
        status: 'completed',
      },
      {
        id: '0191eb70-3333-7000-8000-000000000010',
        venueId: venue2Id,
        slug: 'flute-concerto-past',
        title: 'Solo Bamboo Flute Concert (Past)',
        description: 'Classical evening with master flutists.',
        startsAtOffset: '-25 days',
        status: 'completed',
      },
      // 1 Sold Out
      {
        id: '0191eb70-3333-7000-8000-000000000011',
        venueId: venue3Id,
        slug: 'galileo-premiere-soldout',
        title: 'Life of Galileo: Opening Night (Sold Out)',
        description: 'All 192 seats booked for this premiere.',
        startsAtOffset: '2 days',
        status: 'on_sale',
      },
      // 1 Paused
      {
        id: '0191eb70-3333-7000-8000-000000000012',
        venueId: venue1Id,
        slug: 'stage-refurbishment-paused',
        title: 'Acoustic Tuning & Rehearsal (Paused)',
        description: 'Tickets temporarily withheld for venue calibration.',
        startsAtOffset: '8 days',
        status: 'paused',
      },
    ];

    for (const ev of eventsData) {
      await client.query(
        `
        INSERT INTO events (id, venue_id, slug, title, description, starts_at, doors_at, status)
        VALUES ($1, $2, $3, $4, $5, now() + interval '${ev.startsAtOffset}', now() + interval '${ev.startsAtOffset}' - interval '1 hour', $6)
      `,
        [ev.id, ev.venueId, ev.slug, ev.title, ev.description, ev.status]
      );
    }

    // 5. Generate 192 seats (12 rows A-L x 16 seats) for each event
    const rowLabels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];

    // Collect seats for the featured event to attach sample holds and bookings
    const featuredSeatIds: string[] = [];

    for (let eIdx = 0; eIdx < eventsData.length; eIdx++) {
      const ev = eventsData[eIdx]!;
      let seatCounter = 1;
      for (let r = 0; r < rowLabels.length; r++) {
        const rowLabel = rowLabels[r]!;
        let priceCents = 45000;
        if (r < 4) priceCents = 120000;
        else if (r < 8) priceCents = 85000;

        for (let num = 1; num <= 16; num++) {
          const seatId = `0191eb70-${String(eIdx + 1).padStart(4, '0')}-${String(seatCounter).padStart(4, '0')}-8000-${String(seatCounter).padStart(12, '0')}`;
          seatCounter++;

          await client.query(
            `
            INSERT INTO seats (id, event_id, section, row_label, seat_number, price_cents, version)
            VALUES ($1, $2, 'stalls', $3, $4, $5, 0)
          `,
            [seatId, ev.id, rowLabel, num, priceCents]
          );

          if (ev.id === featuredEventId) {
            featuredSeatIds.push(seatId);
          }
        }
      }
    }

    // 6. Pre-book ~30% of seats (58 seats) on featured event
    const bookedCount = 58;
    for (let i = 0; i < bookedCount; i++) {
      const seatId = featuredSeatIds[i]!;
      const buyerId = buyerIds[i % buyerIds.length]!;
      const bookingId = `0191eb70-5555-7000-8000-${String(i + 1).padStart(12, '0')}`;
      const reference = `BK-${Math.random().toString(36).substring(2, 6).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

      // Seat price
      const seatRow = await client.query(`SELECT price_cents FROM seats WHERE id = $1`, [seatId]);
      const priceCents = seatRow.rows[0]?.price_cents ?? 85000;

      await client.query(
        `
        INSERT INTO bookings (id, reference, user_id, event_id, status, total_cents, currency, payment_ref, paid_at)
        VALUES ($1, $2, $3, $4, 'confirmed', $5, 'BDT', 'pay_mock_${i}', now())
      `,
        [bookingId, reference, buyerId, featuredEventId, priceCents]
      );

      await client.query(
        `
        INSERT INTO booking_seats (booking_id, seat_id, price_cents, booking_status)
        VALUES ($1, $2, $3, 'confirmed')
      `,
        [bookingId, seatId, priceCents]
      );

      await client.query(
        `
        INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, booking_id, request_id, lock_strategy)
        VALUES ($1, 'booking_confirmed', $2, $3, $4, 'req_seed', 'constraint')
      `,
        [buyerId, featuredEventId, seatId, bookingId]
      );
    }

    // 7. Pre-seed Holds on featured event: 5 active holds, 2 already expired holds
    // 5 active holds (seats 60, 61, 62, 63, 64)
    for (let h = 0; h < 5; h++) {
      const seatId = featuredSeatIds[bookedCount + h]!;
      const holdGroupId = `0191eb70-4444-7000-8000-${String(h + 1).padStart(12, '0')}`;
      const holdId = `0191eb70-4444-8000-8000-${String(h + 1).padStart(12, '0')}`;
      const holderId = h === 0 ? demoUserId : buyerIds[h]!; // Seat 60 held by demo user ("held_by_me")

      await client.query(
        `
        INSERT INTO holds (id, hold_group_id, seat_id, event_id, user_id, status, expires_at)
        VALUES ($1, $2, $3, $4, $5, 'active', now() + interval '10 minutes')
      `,
        [holdId, holdGroupId, seatId, featuredEventId, holderId]
      );

      await client.query(
        `
        INSERT INTO ledger (actor_user_id, kind, event_id, seat_id, hold_id, request_id, lock_strategy)
        VALUES ($1, 'hold_created', $2, $3, $4, 'req_seed', 'constraint')
      `,
        [holderId, featuredEventId, seatId, holdId]
      );
    }

    // 2 already expired holds (seats 65, 66) — proves lazy expiry visually
    for (let e = 0; e < 2; e++) {
      const seatId = featuredSeatIds[bookedCount + 5 + e]!;
      const holdGroupId = `0191eb70-4444-7000-9000-${String(e + 1).padStart(12, '0')}`;
      const holdId = `0191eb70-4444-8000-9000-${String(e + 1).padStart(12, '0')}`;
      const holderId = buyerIds[10 + e]!;

      await client.query(
        `
        INSERT INTO holds (id, hold_group_id, seat_id, event_id, user_id, status, expires_at, created_at)
        VALUES ($1, $2, $3, $4, $5, 'active', now() - interval '2 minutes', now() - interval '12 minutes')
      `,
        [holdId, holdGroupId, seatId, featuredEventId, holderId]
      );
    }

    // 8. Book ALL 192 seats on the "Sold Out" event (0191eb70-3333-7000-8000-000000000011)
    const soldOutEventId = '0191eb70-3333-7000-8000-000000000011';
    const soldOutSeatsRes = await client.query(`SELECT id, price_cents FROM seats WHERE event_id = $1`, [soldOutEventId]);
    for (let s = 0; s < soldOutSeatsRes.rows.length; s++) {
      const sRow = soldOutSeatsRes.rows[s]!;
      const bookingId = `0191eb70-6666-7000-8000-${String(s + 1).padStart(12, '0')}`;
      const reference = `BK-SO-${String(s + 1).padStart(4, '0')}-SOLD`;
      await client.query(
        `INSERT INTO bookings (id, reference, user_id, event_id, status, total_cents, currency, payment_ref, paid_at)
         VALUES ($1, $2, $3, $4, 'confirmed', $5, 'BDT', 'pay_soldout', now())`,
        [bookingId, reference, demoUserId, soldOutEventId, sRow.price_cents]
      );
      await client.query(
        `INSERT INTO booking_seats (booking_id, seat_id, price_cents, booking_status)
         VALUES ($1, $2, $3, 'confirmed')`,
        [bookingId, sRow.id, sRow.price_cents]
      );
    }

    await client.query('COMMIT');

    console.log('✅ Seed complete:');
    console.log('   - 1 organizer (organizer@seatlock.test)');
    console.log('   - 1 demo user (demo@seatlock.test)');
    console.log('   - 20 buyer accounts');
    console.log('   - 3 venues in Dhaka');
    console.log('   - 12 events (8 upcoming, 2 past, 1 sold out, 1 paused)');
    console.log('   - 192 seats per event with 3 price tiers');
    console.log('   - Featured event: Midnight Jazz at Karim Hall (with 58 booked, 5 active holds, 2 expired holds)');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Seed failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.includes('seed.ts')) {
  // --if-empty: safe on every deploy, because seed() wipes all data
  const run = async () => {
    if (process.argv.includes('--if-empty')) {
      const { rowCount } = await getPool().query('SELECT 1 FROM users LIMIT 1');
      if (rowCount) return console.log('Database already has data: seed skipped');
    }
    await seed();
  };
  run()
    .then(() => closePool())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
