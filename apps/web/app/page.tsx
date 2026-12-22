'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { EventCard, EventCardData } from '@/components/EventCard';

interface EventsResponse {
  items: EventCardData[];
  nextCursor: string | null;
}

export default function HomePage() {
  const { data, isLoading, error } = useQuery<EventsResponse>({
    queryKey: ['events'],
    queryFn: async () => {
      const res = await fetch('/api/events');
      if (!res.ok) throw new Error('Failed to fetch events');
      return res.json();
    },
  });

  return (
    <div className="w-full min-h-screen py-10 px-4 sm:px-6 md:px-8 max-w-[1160px] mx-auto">
      {/* Hero Marquee Title per Design.md §4.1 & §9 */}
      <section className="mb-12 border-b border-[var(--color-house-raised)] pb-8">
        <div className="flex flex-col gap-2 max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[var(--color-brass)] inline-block" />
            <span className="font-[family-name:var(--font-register)] text-[12px] uppercase tracking-widest text-[var(--color-brass)] font-semibold">
              Dhaka Theatre & Arts Guild
            </span>
          </div>

          <h1 className="text-[36px] sm:text-[48px] font-semibold text-[var(--color-bone)] leading-[1.05] tracking-[-0.02em]">
            Upcoming Performances
          </h1>

          <p className="text-[15px] sm:text-[16px] text-[var(--color-bone-dim)] font-[family-name:var(--font-interface)] leading-[1.6]">
            Every seat is held under row-level database locks and exclusion constraints.
            Select an event to view the live auditorium map.
          </p>
        </div>
      </section>

      {/* Loading sweep line (ZERO SPINNERS per Design rules) */}
      {isLoading && (
        <div className="w-full my-8">
          <div className="sweep-line w-full h-[2px]" />
          <div className="text-center text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)] mt-3">
            Loading playbill…
          </div>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="p-6 border border-[var(--color-danger)] bg-[var(--color-house-raised)] rounded-[var(--radius-hw)] text-[var(--color-danger)] my-8">
          <h2 className="text-[18px] font-semibold mb-1">Failed to load events</h2>
          <p className="text-[14px] text-[var(--color-bone-dim)]">
            Could not reach the booking engine. Ensure the API server is running.
          </p>
        </div>
      )}

      {/* Marquee list of events (stacked strips, not cards) */}
      {data?.items && (
        <section
          aria-label="Events Marquee"
          className="border-t border-[var(--color-house-raised)] divide-y divide-[var(--color-house-raised)]"
        >
          {data.items.length === 0 ? (
            <div className="py-16 text-center text-[var(--color-bone-dim)] font-[family-name:var(--font-marquee)] text-[20px]">
              No performances currently on sale.
            </div>
          ) : (
            data.items.map((event) => <EventCard key={event.id} event={event} />)
          )}
        </section>
      )}
    </div>
  );
}
