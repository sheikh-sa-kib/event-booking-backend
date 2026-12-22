'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { StatBar } from '@/components/StatBar';

interface EventSummary {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  status: string;
  venue: {
    name: string;
    city: string;
  };
  totalSeats: number;
  availableSeats: number;
  heldSeats: number;
  bookedSeats: number;
  minPriceCents: number;
  maxPriceCents: number;
}

export default function OrganizerDashboard() {
  const { data, isLoading, error, refetch } = useQuery<{ items: EventSummary[] }>({
    queryKey: ['organizer-events'],
    queryFn: async () => {
      const res = await fetch('/api/events');
      if (!res.ok) throw new Error('Failed to load performances');
      return res.json();
    },
    refetchInterval: 5000, // 5-second live polling per Design §9 & Tracker T6.1
  });

  const events = data?.items ?? [];

  const totalSoldAll = events.reduce((sum, e) => sum + e.bookedSeats, 0);
  const totalHeldAll = events.reduce((sum, e) => sum + e.heldSeats, 0);
  const totalCapacityAll = events.reduce((sum, e) => sum + e.totalSeats, 0);
  const totalAvailableAll = events.reduce((sum, e) => sum + e.availableSeats, 0);

  return (
    <main className="w-full min-h-screen py-10 px-4 sm:px-6 md:px-8 max-w-[1160px] mx-auto">
      {/* Header */}
      <div className="mb-8 border-b border-[var(--color-house-raised)] pb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold uppercase tracking-widest mb-1">
            Box Office Operations
          </div>
          <h1 className="text-[32px] sm:text-[38px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)]">
            Organizer Console
          </h1>
          <p className="text-[14px] text-[var(--color-bone-dim)] mt-1 font-[family-name:var(--font-interface)]">
            Real-time auditorium capacity, live seat holds, and performance telemetry
          </p>
        </div>

        <div className="flex items-center gap-2 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] px-4 py-2 rounded-[var(--radius-hw)] text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone)] self-start sm:self-auto">
          <span className="w-2 h-2 rounded-full bg-[var(--color-ok)] shadow-[0_0_6px_rgba(111,214,182,0.8)]" />
          <span>Polling live every 5s</span>
        </div>
      </div>

      {/* High-level Aggregate StatBar (Design §8 & §9) */}
      <div className="mb-10 p-6 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] rounded-[var(--radius-hw)] shadow-xl">
        <div className="flex items-center justify-between mb-3 text-[13px] font-[family-name:var(--font-register)] text-[var(--color-bone)]">
          <span className="font-bold uppercase tracking-wider text-[var(--color-brass)]">
            Aggregate Circuit Capacity
          </span>
          <span>
            {totalSoldAll} sold · {totalHeldAll} held · {totalAvailableAll} free / {totalCapacityAll} total
          </span>
        </div>
        <StatBar
          total={totalCapacityAll}
          available={totalAvailableAll}
          held={totalHeldAll}
          booked={totalSoldAll}
          heightClass="h-2.5"
          showLabels={true}
        />
      </div>

      {/* Events List */}
      {isLoading ? (
        <div className="py-24 text-center">
          <div className="sweep-line w-48 mx-auto h-[2px] mb-4" />
          <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone-dim)]">
            Streaming performance statistics…
          </span>
        </div>
      ) : error ? (
        <div className="p-8 bg-[var(--color-house-raised)] border border-[var(--color-danger)] rounded-[var(--radius-hw)] text-center">
          <p className="text-[14px] text-[var(--color-danger)] mb-4 font-[family-name:var(--font-interface)]">
            {error.message}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="py-2 px-4 bg-[var(--color-brass)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[13px]"
          >
            Retry Telemetry
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {events.map((evt) => (
            <div
              key={evt.id}
              className="bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] hover:border-[var(--color-brass)]/40 rounded-[var(--radius-hw)] p-6 transition-all duration-300 flex flex-col gap-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider">
                    {evt.venue.name} · {evt.venue.city}
                  </div>
                  <h2 className="text-[20px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)]">
                    {evt.title}
                  </h2>
                  <div className="text-[13px] text-[var(--color-bone-dim)] font-[family-name:var(--font-interface)]">
                    {new Date(evt.startsAt).toLocaleDateString('en-US', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}{' '}
                    · {new Date(evt.startsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Link
                    href={`/organizer/${evt.slug}`}
                    className="py-2 px-4 bg-[var(--color-house-sunk)] hover:bg-[var(--color-brass)] hover:text-[var(--color-house)] text-[var(--color-bone)] text-[13px] font-[family-name:var(--font-interface)] font-semibold rounded-[var(--radius-sm)] border border-[var(--color-house-raised)] transition-colors"
                  >
                    Live Telemetry →
                  </Link>
                  <Link
                    href={`/events/${evt.slug}`}
                    className="py-2 px-4 text-[13px] text-[var(--color-brass)] hover:underline font-[family-name:var(--font-interface)]"
                  >
                    View Map
                  </Link>
                </div>
              </div>

              {/* Individual Event StatBar */}
              <div className="border-t border-[var(--color-house-sunk)] pt-3">
                <StatBar
                  total={evt.totalSeats}
                  available={evt.availableSeats}
                  held={evt.heldSeats}
                  booked={evt.bookedSeats}
                  heightClass="h-2"
                  showLabels={true}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
