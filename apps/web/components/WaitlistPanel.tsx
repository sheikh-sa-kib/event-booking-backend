'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

interface WaitlistStatus {
  joined: boolean;
  position: number | null;
  notifiedAt: string | null;
}

/** Shown only when every seat is gone. A released seat notifies the next people in line. */
export function WaitlistPanel({ eventId }: { eventId: string }) {
  const queryClient = useQueryClient();
  const key = ['waitlist', eventId];

  const status = useQuery<WaitlistStatus | 'signed-out'>({
    queryKey: key,
    queryFn: async () => {
      const res = await fetch(`/api/events/${eventId}/waitlist`, { credentials: 'include' });
      if (res.status === 401) return 'signed-out';
      if (!res.ok) throw new Error('Could not load the waiting list');
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const toggle = useMutation({
    mutationFn: async (join: boolean) => {
      const res = await fetch(`/api/events/${eventId}/waitlist`, {
        method: join ? 'POST' : 'DELETE',
        credentials: 'include',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? 'Request failed');
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const s = status.data;
  return (
    <section
      aria-labelledby="waitlist-title"
      className="mb-6 p-4 border border-[var(--color-brass-sunk)] bg-[var(--color-house-raised)] rounded-[var(--radius-hw)] font-[family-name:var(--font-interface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div>
        <h2 id="waitlist-title" className="text-[15px] font-semibold text-[var(--color-bone)]">
          Sold out
        </h2>
        <p className="text-[13px] text-[var(--color-bone-dim)]" aria-live="polite">
          {status.isLoading && 'Checking the waiting list…'}
          {status.isError && 'Could not load the waiting list.'}
          {s === 'signed-out' && 'Sign in to join the waiting list. We tell you when a seat comes back.'}
          {s && s !== 'signed-out' && !s.joined && 'Join the waiting list and we will tell you when a seat comes back.'}
          {s && s !== 'signed-out' && s.joined && !s.notifiedAt && `You are number ${s.position} in line.`}
          {s && s !== 'signed-out' && s.notifiedAt && 'A seat was released — pick it on the map below before someone else does.'}
        </p>
        {toggle.error && (
          <p role="alert" className="text-[13px] text-[var(--color-danger)] mt-1">{toggle.error.message}</p>
        )}
      </div>
      {s === 'signed-out' ? (
        <Link href="/sign-in" className="py-2 px-4 bg-[var(--color-brass)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[13px] self-start">
          Sign in
        </Link>
      ) : (
        s && (
          <button
            type="button"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate(!s.joined)}
            className="py-2 px-4 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-semibold rounded-[var(--radius-sm)] text-[13px] disabled:opacity-60 self-start"
          >
            {s.joined ? 'Leave waiting list' : 'Join waiting list'}
          </button>
        )
      )}
    </section>
  );
}
