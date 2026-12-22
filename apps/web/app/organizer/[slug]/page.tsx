'use client';

import React, { use } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { StatBar } from '@/components/StatBar';

interface EventStats {
  total: number;
  available: number;
  held: number;
  booked: number;
  revenueCents: number;
}

interface EventDetail {
  id: string;
  slug: string;
  title: string;
  startsAt: string;
  status: string;
  venue: {
    name: string;
    city: string;
  };
}

export default function PerformanceTelemetryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);

  // 1. Fetch event detail
  const { data: eventData, isLoading: isEventLoading } = useQuery<{ event: EventDetail }>({
    queryKey: ['organizer-event-detail', slug],
    queryFn: async () => {
      const res = await fetch(`/api/events/${slug}`);
      if (!res.ok) throw new Error('Event not found');
      return res.json();
    },
  });

  // 2. Poll stats every 5s per T6.1
  const { data: stats, isLoading: isStatsLoading, error } = useQuery<EventStats>({
    queryKey: ['organizer-event-stats', slug],
    queryFn: async () => {
      const res = await fetch(`/api/events/${slug}/stats`);
      if (!res.ok) throw new Error('Failed to load performance stats');
      return res.json();
    },
    refetchInterval: 5000,
  });

  const event = eventData?.event;

  return (
    <main className="w-full min-h-screen py-10 px-4 sm:px-6 md:px-8 max-w-[1000px] mx-auto">
      {/* Top Breadcrumb */}
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/organizer"
          className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)] hover:text-[var(--color-brass-bright)] transition-colors inline-flex items-center gap-1"
        >
          ← Back to Organizer Console
        </Link>
        {event && (
          <Link
            href={`/events/${event.slug}`}
            className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-brass)] hover:underline"
          >
            Open Live Seat Map →
          </Link>
        )}
      </div>

      {isEventLoading || isStatsLoading ? (
        <div className="py-24 text-center">
          <div className="sweep-line w-48 mx-auto h-[2px] mb-4" />
          <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone-dim)]">
            Connecting to live telemetry feed…
          </span>
        </div>
      ) : error || !stats || !event ? (
        <div className="p-8 bg-[var(--color-house-raised)] border border-[var(--color-danger)] rounded-[var(--radius-hw)] text-center">
          <p className="text-[14px] text-[var(--color-danger)] mb-4 font-[family-name:var(--font-interface)]">
            Could not load telemetry for performance: {slug}
          </p>
          <Link
            href="/organizer"
            className="inline-block py-2.5 px-6 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[13px]"
          >
            Return to Console
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {/* Header */}
          <div className="border-b border-[var(--color-house-raised)] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold uppercase tracking-widest mb-1">
                Live Performance Telemetry
              </div>
              <h1 className="text-[32px] sm:text-[40px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)]">
                {event.title}
              </h1>
              <p className="text-[14px] text-[var(--color-bone-dim)] mt-1 font-[family-name:var(--font-interface)]">
                {new Date(event.startsAt).toLocaleDateString('en-US', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}{' '}
                · {new Date(event.startsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}{' '}
                · {event.venue.name}
              </p>
            </div>

            <div className="flex items-center gap-2 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] px-4 py-2 rounded-[var(--radius-hw)] text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone)] self-start md:self-auto">
              <span className="w-2 h-2 rounded-full bg-[var(--color-ok)] shadow-[0_0_6px_rgba(111,214,182,0.8)]" />
              <span>Live · 5s Poll</span>
            </div>
          </div>

          {/* Large StatBar */}
          <div className="p-6 sm:p-8 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] rounded-[var(--radius-hw)] shadow-2xl flex flex-col gap-6">
            <div>
              <div className="text-[13px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-bold uppercase tracking-wider mb-2">
                Real-Time Auditorium Status
              </div>
              <StatBar
                total={stats.total}
                available={stats.available}
                held={stats.held}
                booked={stats.booked}
                heightClass="h-4"
                showLabels={true}
              />
            </div>

            {/* Metrics Breakdown Matrix */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-[var(--color-house-sunk)] pt-6">
              <div className="p-4 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
                <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider">
                  Available Free
                </div>
                <div className="text-[28px] font-bold text-[var(--color-seat-mine)] font-[family-name:var(--font-register)] mt-1">
                  {stats.available}
                </div>
              </div>

              <div className="p-4 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
                <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider">
                  Active Holds
                </div>
                <div className="text-[28px] font-bold text-[var(--color-brass)] font-[family-name:var(--font-register)] mt-1">
                  {stats.held}
                </div>
              </div>

              <div className="p-4 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
                <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider">
                  Confirmed Sold
                </div>
                <div className="text-[28px] font-bold text-[var(--color-bone)] font-[family-name:var(--font-register)] mt-1">
                  {stats.booked}
                </div>
              </div>

              <div className="p-4 bg-[var(--color-house-sunk)] rounded-[var(--radius-sm)]">
                <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider">
                  Gross Revenue
                </div>
                <div className="text-[28px] font-bold text-[var(--color-brass-bright)] font-[family-name:var(--font-register)] mt-1">
                  ৳{(stats.revenueCents / 100).toFixed(0)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
