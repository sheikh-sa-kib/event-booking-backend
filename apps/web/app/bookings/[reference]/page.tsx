'use client';

import React, { use, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TicketStub } from '@/components/TicketStub';

interface BookingSeat {
  id: string;
  section: string;
  rowLabel: string;
  seatNumber: number;
  label: string;
  priceCents: number;
}

interface BookingData {
  id: string;
  reference: string;
  userId: string;
  eventId: string;
  status: string;
  totalCents: number;
  currency: string;
  paymentRef: string | null;
  createdAt: string;
  paidAt: string | null;
  event: {
    id: string;
    slug: string;
    title: string;
    startsAt: string;
    doorsAt: string | null;
    venueName: string;
    venueCity: string;
  };
  seats: BookingSeat[];
}

export default function BookingConfirmationPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = use(params);
  const [copied, setCopied] = useState<boolean>(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const queryClient = useQueryClient();
  // One key per page visit: a double-click or a retry replays instead of cancelling twice
  const [cancelKey] = useState(() => crypto.randomUUID());
  const cancel = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/bookings/${reference}/cancel`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Idempotency-Key': cancelKey },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? 'Could not cancel this booking');
      return body;
    },
    onSuccess: (body) => {
      queryClient.setQueryData(['booking', reference], body);
      setConfirmingCancel(false);
    },
  });

  const { data, isLoading, error } = useQuery<{ booking: BookingData }>({
    queryKey: ['booking', reference],
    queryFn: async () => {
      const res = await fetch(`/api/bookings/${reference}`, {
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Booking not found');
      return res.json();
    },
  });

  const handleCopy = () => {
    if (navigator?.clipboard) {
      navigator.clipboard.writeText(reference);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (isLoading) {
    return (
      <main className="w-full min-h-[80vh] flex flex-col items-center justify-center px-4">
        <div className="sweep-line w-48 h-[2px] mb-4" />
        <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone-dim)]">
          Retrieving ticket confirmation…
        </span>
      </main>
    );
  }

  if (error || !data?.booking) {
    return (
      <main className="w-full min-h-[80vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full p-8 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] rounded-[var(--radius-hw)] text-center shadow-2xl">
          <h1 className="text-[24px] font-semibold text-[var(--color-bone)] mb-2 font-[family-name:var(--font-display)]">
            Booking Not Found
          </h1>
          <p className="text-[14px] text-[var(--color-bone-dim)] mb-6 font-[family-name:var(--font-interface)]">
            Could not find an active reservation for reference {reference}.
          </p>
          <Link
            href="/"
            className="inline-block py-2.5 px-6 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] transition-colors text-[14px]"
          >
            Return to Performances
          </Link>
        </div>
      </main>
    );
  }

  const booking = data.booking;
  const totalBdt = (booking.totalCents / 100).toFixed(0);

  return (
    <main className="w-full min-h-screen py-10 px-4 sm:px-6 flex flex-col items-center">
      {/* Back Link */}
      <div className="w-full max-w-[540px] mb-6 flex items-center justify-between">
        <Link
          href="/"
          className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)] hover:text-[var(--color-brass-bright)] transition-colors inline-flex items-center gap-1"
        >
          ← All Performances
        </Link>
        <Link
          href="/bookings"
          className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-brass)] hover:underline"
        >
          View all your bookings →
        </Link>
      </div>

      {/* Confirmed Ticket Stub */}
      <TicketStub
        urgency="calm"
        childrenTop={
          <div className="flex flex-col gap-4">
            {/* Status indicator badge */}
            <div className="flex items-center justify-between">
              {booking.status === 'confirmed' ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-ok)]/10 text-[var(--color-ok)] text-[11px] font-[family-name:var(--font-register)] font-bold tracking-wider uppercase border border-[var(--color-ok)]/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-ok)]" />
                  Confirmed & Paid
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-bone-faint)]/10 text-[var(--color-bone-dim)] text-[11px] font-[family-name:var(--font-register)] font-bold tracking-wider uppercase border border-[var(--color-bone-faint)]/30">
                  {booking.status === 'cancelled' ? 'Cancelled · Refunded' : booking.status}
                </span>
              )}
              <span className="text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)]">
                {new Date(booking.paidAt ?? booking.createdAt).toLocaleDateString()}
              </span>
            </div>

            <div>
              <h1 className="text-[26px] sm:text-[32px] font-semibold text-[var(--color-bone)] leading-snug font-[family-name:var(--font-display)]">
                {booking.event.title}
              </h1>
              <p className="text-[13px] text-[var(--color-bone-dim)] mt-1 font-[family-name:var(--font-interface)]">
                {new Date(booking.event.startsAt).toLocaleDateString('en-US', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}{' '}
                · {new Date(booking.event.startsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}{' '}
                · {booking.event.venueName}, {booking.event.venueCity}
              </p>
            </div>

            {/* Reserved seats chips */}
            <div className="border-t border-[var(--color-house-sunk)] pt-4 mt-2">
              <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider mb-2">
                Reserved Seats ({booking.seats.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {booking.seats.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center gap-2 bg-[var(--color-house-sunk)] border border-[var(--color-house-raised)] px-3 py-1.5 rounded-[var(--radius-sm)]"
                  >
                    <span className="font-[family-name:var(--font-register)] font-bold text-[13px] text-[var(--color-bone)]">
                      {s.label}
                    </span>
                    <span className="text-[11px] text-[var(--color-brass)] font-[family-name:var(--font-register)]">
                      ৳{(s.priceCents / 100).toFixed(0)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        }
        childrenBottom={
          <div className="flex flex-col items-center text-center gap-4">
            <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold uppercase tracking-widest">
              Door Entry Code
            </div>

            {/* Prominent Booking Reference */}
            <div className="flex items-center gap-3 bg-[var(--color-house-sunk)] border border-[var(--color-house-raised)] px-5 py-3 rounded-[var(--radius-sm)]">
              <span className="font-[family-name:var(--font-register)] text-[22px] sm:text-[26px] font-bold text-[var(--color-bone)] tracking-wider select-all">
                {booking.reference}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="text-[12px] text-[var(--color-brass)] hover:text-[var(--color-brass-bright)] underline font-[family-name:var(--font-interface)]"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>

            <div className="flex items-center justify-between w-full border-t border-[var(--color-house-sunk)] pt-4 text-[12px] text-[var(--color-bone-dim)] font-[family-name:var(--font-interface)]">
              <span>Total Paid: ৳{totalBdt}</span>
              <span className="font-[family-name:var(--font-register)] text-[11px] text-[var(--color-bone-faint)]">
                Ref: {booking.paymentRef ?? 'Cashless'}
              </span>
            </div>
          </div>
        }
      />

      {booking.status === 'confirmed' && new Date(booking.event.startsAt) > new Date() && (
        <div className="w-full max-w-[540px] mt-6 text-center font-[family-name:var(--font-interface)]">
          {!confirmingCancel ? (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              className="text-[13px] text-[var(--color-bone-dim)] hover:text-[var(--color-danger)] underline"
            >
              Cancel this booking
            </button>
          ) : (
            <div role="alertdialog" aria-labelledby="cancel-title" className="p-4 border border-[var(--color-house-sunk)] rounded-[var(--radius-sm)] bg-[var(--color-house-raised)]">
              <p id="cancel-title" className="text-[14px] text-[var(--color-bone)] mb-3">
                Cancel {booking.seats.length} seat{booking.seats.length === 1 ? '' : 's'} and refund ৳{totalBdt}? The seats go back on sale immediately.
              </p>
              <div className="flex justify-center gap-3">
                <button
                  type="button"
                  disabled={cancel.isPending}
                  onClick={() => cancel.mutate()}
                  className="py-2 px-4 bg-[var(--color-danger)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[13px] disabled:opacity-60"
                >
                  {cancel.isPending ? 'Cancelling…' : 'Yes, cancel and refund'}
                </button>
                <button type="button" onClick={() => setConfirmingCancel(false)} className="py-2 px-4 text-[13px] text-[var(--color-bone-dim)] underline">
                  Keep my seats
                </button>
              </div>
              {cancel.error && (
                <p role="alert" className="mt-3 text-[13px] text-[var(--color-danger)]">{cancel.error.message}</p>
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
