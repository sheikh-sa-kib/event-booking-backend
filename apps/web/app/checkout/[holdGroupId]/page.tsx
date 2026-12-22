'use client';

import React, { use, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { TicketStub } from '@/components/TicketStub';
import { Countdown } from '@/components/Countdown';
import { useSelectionStore } from '@/lib/store';

interface HoldItem {
  id: string;
  holdGroupId: string;
  seatId: string;
  eventId: string;
  status: string;
  expiresAt: string;
  eventTitle: string;
  venueName: string;
  startsAt: string;
  seatLabel: string;
  priceCents: number;
}

interface HoldsMineResponse {
  holds: HoldItem[];
  serverTime: string;
}

export default function CheckoutPage({
  params,
}: {
  params: Promise<{ holdGroupId: string }>;
}) {
  const { holdGroupId } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();

  const [urgency, setUrgency] = useState<'calm' | 'warn' | 'danger'>('calm');
  const [isExpired, setIsExpired] = useState<boolean>(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const clearHold = useSelectionStore((s) => s.clearHold);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  // 1. Fetch user's active holds to locate this group
  const { data, isLoading, error } = useQuery<HoldsMineResponse>({
    queryKey: ['holds-mine'],
    queryFn: async () => {
      const res = await fetch('/api/holds/mine', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (res.status === 401) {
        router.push(`/sign-in?next=/checkout/${holdGroupId}`);
        throw new Error('Authentication required');
      }
      if (!res.ok) throw new Error('Failed to load active holds');
      return res.json();
    },
    refetchInterval: isExpired ? false : 5000,
  });

  // Release hold mutation
  const releaseMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/holds/${holdGroupId}`, {
        method: 'DELETE',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        credentials: 'include',
      });
      if (!res.ok && res.status !== 404) {
        throw new Error('Failed to release hold');
      }
    },
    onSuccess: () => {
      clearHold();
      queryClient.invalidateQueries({ queryKey: ['holds-mine'] });
      router.push('/');
    },
  });

  // Pay / Book mutation
  const bookMutation = useMutation({
    mutationFn: async () => {
      setPaymentError(null);
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        credentials: 'include',
        body: JSON.stringify({ holdGroupId }),
      });

      if (res.status === 402) {
        // Declined: Reset idempotency key for new retry attempt
        idempotencyKeyRef.current = crypto.randomUUID();
        const errJson = await res.json();
        throw new Error(errJson?.error?.message ?? 'Payment was declined by card issuer.');
      }

      if (res.status === 409) {
        setIsExpired(true);
        throw new Error('Your hold has expired.');
      }

      if (!res.ok) {
        idempotencyKeyRef.current = crypto.randomUUID();
        const errJson = await res.json();
        throw new Error(errJson?.error?.message ?? 'Payment processing failed.');
      }

      return res.json();
    },
    onSuccess: (resData) => {
      clearHold();
      const ref = resData.booking.reference;
      router.push(`/bookings/${ref}`);
    },
    onError: (err: Error) => {
      setPaymentError(err.message);
    },
  });

  const groupHolds = data?.holds.filter((h) => h.holdGroupId === holdGroupId) ?? [];
  const firstHold = groupHolds[0];

  const totalCents = groupHolds.reduce((sum, h) => sum + h.priceCents, 0);
  const totalBdt = (totalCents / 100).toFixed(0);

  const expiresAt = firstHold?.expiresAt ?? '';
  const serverTime = data?.serverTime ?? new Date().toISOString();

  // Expired hold full-screen notice
  if (isExpired || (!isLoading && groupHolds.length === 0)) {
    return (
      <main className="w-full min-h-[80vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full p-8 bg-[var(--color-house-raised)] border border-[var(--color-danger)] rounded-[var(--radius-hw)] text-center shadow-2xl">
          <div className="w-12 h-12 rounded-full bg-[var(--color-danger)]/10 text-[var(--color-danger)] flex items-center justify-center mx-auto mb-4 text-2xl font-bold font-[family-name:var(--font-register)]">
            ✕
          </div>
          <h1 className="text-[26px] font-semibold text-[var(--color-bone)] mb-2 font-[family-name:var(--font-display)]">
            Your hold expired
          </h1>
          <p className="text-[14px] text-[var(--color-bone-dim)] mb-6 font-[family-name:var(--font-interface)]">
            Seats were returned to the general pool for other patrons. Pick your seats again to continue.
          </p>
          <Link
            href="/"
            className="inline-block w-full py-3 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-[family-name:var(--font-interface)] font-semibold rounded-[var(--radius-sm)] transition-colors text-center"
          >
            Return to Performances
          </Link>
        </div>
      </main>
    );
  }

  if (isLoading) {
    return (
      <main className="w-full min-h-[80vh] flex flex-col items-center justify-center px-4">
        <div className="sweep-line w-48 h-[2px] mb-4" />
        <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone-dim)]">
          Retrieving held seats…
        </span>
      </main>
    );
  }

  return (
    <main className="w-full min-h-screen py-10 px-4 sm:px-6">
      {/* 1px Brass sweep line during payment processing (NO spinners!) */}
      {(bookMutation.isPending || releaseMutation.isPending) && (
        <div className="sweep-line w-full h-[2px] fixed top-16 left-0 z-50" />
      )}

      {/* Top back navigation */}
      <div className="max-w-[540px] mx-auto mb-6">
        <Link
          href="/"
          className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)] hover:text-[var(--color-brass-bright)] transition-colors inline-flex items-center gap-1"
        >
          ← Cancel and return
        </Link>
      </div>

      {/* Payment Error Banner if card declined (402) */}
      {paymentError && (
        <div className="max-w-[540px] mx-auto mb-6 p-4 bg-[var(--color-house-raised)] border border-[var(--color-danger)] rounded-[var(--radius-hw)] text-[var(--color-danger)] flex items-center justify-between text-[13px]">
          <div>
            <strong>Payment Declined:</strong> {paymentError}
          </div>
          <button
            type="button"
            onClick={() => setPaymentError(null)}
            className="text-[12px] underline ml-4 hover:text-[var(--color-bone)]"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* The Ticket Stub (Design.md §7) */}
      <TicketStub
        urgency={urgency}
        childrenTop={
          <div className="flex flex-col gap-4">
            <div className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold uppercase tracking-widest">
              Admit Reservation
            </div>

            <div>
              <h1 className="text-[26px] sm:text-[30px] font-semibold text-[var(--color-bone)] leading-snug font-[family-name:var(--font-display)]">
                {firstHold?.eventTitle}
              </h1>
              <p className="text-[13px] text-[var(--color-bone-dim)] mt-1 font-[family-name:var(--font-interface)]">
                {new Date(firstHold?.startsAt ?? '').toLocaleDateString('en-US', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}{' '}
                · {new Date(firstHold?.startsAt ?? '').toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}{' '}
                · {firstHold?.venueName}
              </p>
            </div>

            {/* Seats and pricing breakdown */}
            <div className="border-t border-[var(--color-house-sunk)] pt-4 mt-2 flex flex-col gap-2">
              <div className="text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-faint)] uppercase tracking-wider">
                Selected Seats
              </div>

              <div className="flex flex-wrap gap-2">
                {groupHolds.map((h) => (
                  <div
                    key={h.seatId}
                    className="flex items-center gap-2 bg-[var(--color-house-sunk)] border border-[var(--color-house-raised)] px-3 py-1.5 rounded-[var(--radius-sm)]"
                  >
                    <span className="font-[family-name:var(--font-register)] font-bold text-[13px] text-[var(--color-bone)]">
                      {h.seatLabel}
                    </span>
                    <span className="text-[12px] text-[var(--color-brass)] font-[family-name:var(--font-register)]">
                      ৳{(h.priceCents / 100).toFixed(0)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-[var(--color-house-sunk)] pt-3 mt-2">
                <span className="text-[14px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)]">
                  Total Due
                </span>
                <span className="text-[24px] font-bold text-[var(--color-brass-bright)] font-[family-name:var(--font-register)]">
                  ৳{totalBdt}
                </span>
              </div>
            </div>
          </div>
        }
        childrenBottom={
          <div className="flex flex-col items-center text-center gap-4">
            {/* Live server-anchored countdown */}
            {expiresAt && (
              <div className="flex flex-col items-center">
                <Countdown
                  expiresAt={expiresAt}
                  serverTime={serverTime}
                  onExpire={() => setIsExpired(true)}
                  onUrgencyChange={setUrgency}
                  className="text-[34px] sm:text-[42px] font-bold"
                />
                <span className="text-[12px] text-[var(--color-bone-dim)] font-[family-name:var(--font-interface)] mt-1">
                  seats held until{' '}
                  {new Date(expiresAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                </span>
              </div>
            )}

            {/* Actions: Pay or Release */}
            <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-3 mt-2">
              <button
                type="button"
                disabled={bookMutation.isPending || isExpired}
                onClick={() => bookMutation.mutate()}
                className="w-full sm:w-auto flex-1 py-3 px-6 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] disabled:opacity-50 text-[var(--color-house)] font-[family-name:var(--font-interface)] font-semibold rounded-[var(--radius-sm)] transition-colors shadow-lg text-[14px]"
              >
                {bookMutation.isPending ? 'Processing payment…' : `Pay ৳${totalBdt}`}
              </button>

              <button
                type="button"
                disabled={releaseMutation.isPending || bookMutation.isPending}
                onClick={() => releaseMutation.mutate()}
                className="w-full sm:w-auto py-3 px-4 text-[13px] text-[var(--color-bone-dim)] hover:text-[var(--color-danger)] font-[family-name:var(--font-interface)] transition-colors"
              >
                Release seats
              </button>
            </div>
          </div>
        }
      />
    </main>
  );
}
