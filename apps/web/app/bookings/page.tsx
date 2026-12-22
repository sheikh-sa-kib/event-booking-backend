'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

interface BookingItem {
  id: string;
  reference: string;
  status: 'confirmed' | 'pending' | 'failed' | 'cancelled' | 'abandoned';
  totalCents: number;
  currency: string;
  createdAt: string;
  paidAt: string | null;
  event: {
    id: string;
    slug: string;
    title: string;
    startsAt: string;
    venueName: string;
    venueCity: string;
  };
  seats: {
    id: string;
    label: string;
    priceCents: number;
  }[];
}

export default function BookingsPage() {
  const { data, isLoading, error } = useQuery<{ bookings: BookingItem[] }>({
    queryKey: ['my-bookings'],
    queryFn: async () => {
      const res = await fetch('/api/bookings/mine', {
        credentials: 'include',
      });
      if (res.status === 401) {
        throw new Error('Authentication required');
      }
      if (!res.ok) throw new Error('Failed to load bookings');
      return res.json();
    },
  });

  const bookings = data?.bookings ?? [];

  return (
    <main className="w-full min-h-screen py-10 px-4 sm:px-6 md:px-8 max-w-[1000px] mx-auto">
      {/* Page Header */}
      <div className="mb-8 border-b border-[var(--color-house-raised)] pb-6 flex items-center justify-between">
        <div>
          <h1 className="text-[32px] sm:text-[38px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)]">
            My Bookings
          </h1>
          <p className="text-[14px] text-[var(--color-bone-dim)] mt-1 font-[family-name:var(--font-interface)]">
            Your admission tickets and reservation history
          </p>
        </div>
        <Link
          href="/"
          className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-brass)] hover:underline"
        >
          Browse performances →
        </Link>
      </div>

      {isLoading ? (
        <div className="py-24 text-center">
          <div className="sweep-line w-48 mx-auto h-[2px] mb-4" />
          <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone-dim)]">
            Loading reservations…
          </span>
        </div>
      ) : error ? (
        <div className="p-8 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] rounded-[var(--radius-hw)] text-center">
          <p className="text-[14px] text-[var(--color-danger)] font-[family-name:var(--font-interface)] mb-4">
            {error.message}
          </p>
          <Link
            href="/sign-in?next=/bookings"
            className="inline-block py-2.5 px-6 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[13px]"
          >
            Sign In to View Bookings
          </Link>
        </div>
      ) : bookings.length === 0 ? (
        <div className="py-20 text-center bg-[var(--color-house-sunk)]/40 border border-[var(--color-house-raised)] rounded-[var(--radius-hw)] p-8">
          <h2 className="text-[22px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)] mb-2">
            No bookings found
          </h2>
          <p className="text-[14px] text-[var(--color-bone-dim)] mb-6 max-w-sm mx-auto font-[family-name:var(--font-interface)]">
            You haven&apos;t reserved tickets for any upcoming performances yet.
          </p>
          <Link
            href="/"
            className="inline-block py-2.5 px-6 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[14px] transition-colors"
          >
            Explore Auditorium Schedule
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {bookings.map((b) => {
            const isConfirmed = b.status === 'confirmed';
            return (
              <div
                key={b.id}
                className="bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] hover:border-[var(--color-brass)]/40 rounded-[var(--radius-hw)] p-5 sm:p-6 transition-all duration-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-[family-name:var(--font-register)] font-bold uppercase tracking-wider ${
                        isConfirmed
                          ? 'bg-[var(--color-ok)]/10 text-[var(--color-ok)] border border-[var(--color-ok)]/20'
                          : 'bg-[var(--color-danger)]/10 text-[var(--color-danger)] border border-[var(--color-danger)]/20'
                      }`}
                    >
                      {b.status}
                    </span>
                    <span className="font-[family-name:var(--font-register)] text-[14px] font-bold text-[var(--color-bone)]">
                      {b.reference}
                    </span>
                  </div>

                  <h3 className="text-[18px] sm:text-[20px] font-semibold text-[var(--color-bone)] font-[family-name:var(--font-display)]">
                    {b.event.title}
                  </h3>

                  <div className="text-[13px] text-[var(--color-bone-dim)] font-[family-name:var(--font-interface)]">
                    {new Date(b.event.startsAt).toLocaleDateString('en-US', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    })}{' '}
                    · {b.event.venueName} · Seats: {b.seats.map((s) => s.label).join(', ')}
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between border-t sm:border-t-0 border-[var(--color-house-sunk)] pt-3 sm:pt-0">
                  <div className="text-[18px] font-bold text-[var(--color-brass-bright)] font-[family-name:var(--font-register)]">
                    ৳{(b.totalCents / 100).toFixed(0)}
                  </div>

                  {isConfirmed && (
                    <Link
                      href={`/bookings/${b.reference}`}
                      className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-brass)] hover:underline mt-1"
                    >
                      View Ticket Stub →
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
