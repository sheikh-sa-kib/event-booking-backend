'use client';

import React, { use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { WaitlistPanel } from '@/components/WaitlistPanel';
import { SeatMap } from '@/components/SeatMap';
import { SelectionFooter } from '@/components/SelectionFooter';
import { useSelectionStore, SelectedSeat } from '@/lib/store';
import { SeatData } from '@/components/Seat';

interface EventDetail {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  startsAt: string;
  doorsAt: string | null;
  status: string;
  venue: {
    id: string;
    name: string;
    city: string;
    timezone: string;
  };
}

interface SeatsResponse {
  seats: SeatData[];
  serverTime: string;
}

export default function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();

  const selectedSeats = useSelectionStore((s) => s.selectedSeats);
  const justTakenSeatIds = useSelectionStore((s) => s.justTakenSeatIds);
  const toggleSeat = useSelectionStore((s) => s.toggleSeat);
  const clearSelection = useSelectionStore((s) => s.clearSelection);
  const markJustTaken = useSelectionStore((s) => s.markJustTaken);
  const setHold = useSelectionStore((s) => s.setHold);

  // The selection store is global: drop seats picked on another event's map
  React.useEffect(() => {
    clearSelection();
  }, [id, clearSelection]);

  // 1. Fetch event metadata
  const { data: eventData, isLoading: isEventLoading } = useQuery<{ event: EventDetail }>({
    queryKey: ['event', id],
    queryFn: async () => {
      const res = await fetch(`/api/events/${id}`);
      if (!res.ok) throw new Error('Event not found');
      return res.json();
    },
  });

  // 2. Poll seats every 4000ms per AppFlow.md §2
  const { data: seatsData, isLoading: isSeatsLoading } = useQuery<SeatsResponse>({
    queryKey: ['event-seats', id],
    queryFn: async () => {
      const res = await fetch(`/api/events/${id}/seats`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Failed to load seat map');
      return res.json();
    },
    refetchInterval: 4000, // 4-second polling for live seat contention
  });

  const removeSeats = useSelectionStore((s) => s.removeSeats);
  const idempotencyKeyRef = React.useRef<string>(crypto.randomUUID());

  // Hold seats mutation
  const holdMutation = useMutation({
    mutationFn: async (seats: SelectedSeat[]) => {
      // Use stored idempotency key for this attempt
      const idempotencyKey = idempotencyKeyRef.current;
      const res = await fetch('/api/holds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        credentials: 'include',
        body: JSON.stringify({
          eventId: eventData?.event.id ?? id,
          seatIds: seats.map((s) => s.id),
        }),
      });

      if (res.status === 401) {
        // Redirect to login preserving destination
        router.push(`/sign-in?next=/events/${id}`);
        throw new Error('Authentication required');
      }

      if (res.status === 409) {
        // Reset stored idempotency key for next attempt
        idempotencyKeyRef.current = crypto.randomUUID();
        const errorData = await res.json();
        const takenIds: string[] = errorData?.error?.details?.seatIds ?? seats.map((s) => s.id);
        
        // Find human-readable seat labels for the taken seats
        const takenLabels = takenIds
          .map((tid) => seats.find((s) => s.id === tid)?.label ?? seatsData?.seats?.find((s) => s.id === tid)?.label)
          .filter(Boolean);
        const nameStr = takenLabels.length > 0 ? takenLabels.join(', ') : 'One or more seats';

        // 1. Mark just taken with crimson pulse
        markJustTaken(takenIds);
        // 2. Trim selection to seats that are still free (keep others selected)
        removeSeats(takenIds);
        // 3. Invalidate seats query so map repaints immediately
        queryClient.invalidateQueries({ queryKey: ['event-seats', id] });

        throw new Error(
          errorData?.error?.message ?? `Seat ${nameStr} was taken a second before you. Pick another.`
        );
      }

      if (!res.ok) {
        idempotencyKeyRef.current = crypto.randomUUID();
        const errorData = await res.json();
        throw new Error(errorData?.error?.message ?? 'Failed to place hold');
      }

      // Reset stored idempotency key on success
      idempotencyKeyRef.current = crypto.randomUUID();
      return res.json();
    },
    onSuccess: (data) => {
      setHold(data.holdGroupId, data.expiresAt, data.serverTime);
      queryClient.invalidateQueries({ queryKey: ['event-seats', id] });
      router.push(`/checkout/${data.holdGroupId}`);
    },
  });

  const handleToggleSeat = (seat: SeatData) => {
    toggleSeat({
      id: seat.id,
      label: seat.label,
      priceCents: seat.priceCents,
    });
  };

  const handleHoldSeats = () => {
    if (selectedSeats.length === 0) return;
    holdMutation.mutate(selectedSeats);
  };

  const event = eventData?.event;
  const seats = seatsData?.seats ?? [];
  const selectedSeatIds = selectedSeats.map((s) => s.id);

  const availableCount = seats.filter((s) => s.status === 'available').length;
  const totalCount = seats.length;

  const formattedDate = event
    ? new Date(event.startsAt).toLocaleDateString('en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '';

  const formattedTime = event
    ? new Date(event.startsAt).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    : '';

  return (
    <div className="w-full min-h-screen flex flex-col justify-between">
      {/* Top Sweep Line during hold mutation or initial loading */}
      {(holdMutation.isPending || isEventLoading || isSeatsLoading) && (
        <div className="sweep-line w-full h-[2px] sticky top-16 z-50" />
      )}

      {/* Main Auditorium Page Container */}
      <div className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 md:px-8 py-8">
        {/* Back Link */}
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)] hover:text-[var(--color-brass-bright)] transition-colors"
          >
            ← Back to all performances
          </Link>
        </div>

        {/* Event Header */}
        {event && (
          <header className="mb-8 border-b border-[var(--color-house-raised)] pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[12px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold uppercase tracking-wider">
                <span>{event.venue.name}</span>
                <span>·</span>
                <span>{event.venue.city}</span>
              </div>

              <h1 className="text-[28px] sm:text-[38px] font-semibold text-[var(--color-bone)] leading-tight">
                {event.title}
              </h1>

              <div className="text-[14px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)]">
                {formattedDate} · Doors open at {event.doorsAt ? new Date(event.doorsAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : formattedTime} (Performance: {formattedTime})
              </div>
            </div>

            {/* Live seats remaining indicator */}
            <div className="flex items-center gap-3 bg-[var(--color-house-raised)] border border-[var(--color-house-sunk)] px-4 py-2 rounded-[var(--radius-hw)] self-start md:self-auto">
              <span className="w-2 h-2 rounded-full bg-[var(--color-ok)] shadow-[0_0_6px_rgba(111,214,182,0.8)] inline-block" />
              <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone)]">
                <strong>{availableCount}</strong> of {totalCount} seats available
              </span>
            </div>
          </header>
        )}

        {event && totalCount > 0 && availableCount === 0 && <WaitlistPanel eventId={event.id} />}

        {/* Hold error message if race lost */}
        {holdMutation.isError && (
          <div className="mb-6 p-4 border border-[var(--color-danger)] bg-[var(--color-house-raised)] rounded-[var(--radius-hw)] text-[var(--color-danger)] flex items-center justify-between">
            <div>
              <strong>Hold Conflict:</strong> {holdMutation.error?.message}
            </div>
            <button
              type="button"
              onClick={() => holdMutation.reset()}
              className="text-[12px] underline hover:text-[var(--color-bone)] ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Auditorium Hero Seat Map */}
        <section
          aria-label="Auditorium Seating Map"
          className="w-full relative py-6 bg-[var(--color-house-sunk)]/60 rounded-[var(--radius-sf)] border border-[var(--color-house-raised)] shadow-2xl"
        >
          {isSeatsLoading ? (
            <div className="py-24 text-center">
              <div className="sweep-line w-48 mx-auto h-[2px] mb-4" />
              <span className="font-[family-name:var(--font-register)] text-[13px] text-[var(--color-bone-dim)]">
                Assembling auditorium map…
              </span>
            </div>
          ) : (
            <SeatMap
              seats={seats}
              selectedSeatIds={selectedSeatIds}
              justTakenSeatIds={justTakenSeatIds}
              onToggleSeat={handleToggleSeat}
              isPending={holdMutation.isPending}
            />
          )}
        </section>
      </div>

      {/* Sticky Selection Footer */}
      <SelectionFooter
        selectedSeats={selectedSeats}
        onHold={handleHoldSeats}
        onClear={clearSelection}
        isPending={holdMutation.isPending}
      />
    </div>
  );
}
