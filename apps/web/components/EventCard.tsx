import React from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { StatBar } from './StatBar';

export interface EventCardData {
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
  };
  minPriceCents: number;
  maxPriceCents: number;
  totalSeats: number;
  bookedSeats: number;
  heldSeats: number;
  availableSeats: number;
}

interface EventCardProps {
  event: EventCardData;
}

export function EventCard({ event }: EventCardProps) {
  const date = new Date(event.startsAt);
  const dayOfWeek = date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const dayNumber = date.toLocaleDateString('en-US', { day: '2-digit' });
  const month = date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const formattedTime = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  const isSoldOut = event.availableSeats <= 0;
  const priceRange =
    event.minPriceCents === event.maxPriceCents
      ? `৳${(event.minPriceCents / 100).toLocaleString('en-US')}`
      : `৳${(event.minPriceCents / 100).toLocaleString('en-US')} – ৳${(event.maxPriceCents / 100).toLocaleString('en-US')}`;

  return (
    <Link
      href={`/events/${event.slug || event.id}`}
      className={clsx(
        'group block w-full border-b border-[var(--color-house-raised)] py-5 px-4 transition-colors duration-150',
        'hover:bg-[var(--color-house-raised)] focus-visible:bg-[var(--color-house-raised)]',
        isSoldOut && 'opacity-60 grayscale'
      )}
    >
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Left: Date calendar tab + Event details */}
        <div className="flex items-start sm:items-center gap-5">
          {/* Calendar tab (Martian Mono stacked) */}
          <div
            className={clsx(
              'flex flex-col items-center justify-center w-14 py-2 rounded-[var(--radius-hw)] font-[family-name:var(--font-register)] border transition-colors duration-150',
              isSoldOut
                ? 'bg-[var(--color-house-sunk)] border-[var(--color-bone-faint)] text-[var(--color-bone-faint)]'
                : 'bg-[var(--color-house-sunk)] border-[var(--color-brass-sunk)] text-[var(--color-brass)] group-hover:border-[var(--color-brass-bright)] group-hover:text-[var(--color-brass-bright)]'
            )}
          >
            <span className="text-[10px] tracking-wider font-medium leading-none">{dayOfWeek}</span>
            <span className="text-[18px] font-bold my-0.5 leading-none">{dayNumber}</span>
            <span className="text-[10px] tracking-wider font-medium leading-none">{month}</span>
          </div>

          {/* Title & Venue / Time / Price */}
          <div className="flex flex-col gap-1">
            <h2 className="text-[18px] sm:text-[20px] font-semibold text-[var(--color-bone)] group-hover:text-[var(--color-brass-bright)] transition-colors line-clamp-1">
              {event.title}
            </h2>
            <div className="text-[13px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)] flex flex-wrap items-center gap-x-2">
              <span>{event.venue.name}, {event.venue.city}</span>
              <span>·</span>
              <span>{formattedTime}</span>
            </div>
            <div className="text-[13px] font-[family-name:var(--font-register)] text-[var(--color-brass)] font-semibold mt-0.5">
              {priceRange}
            </div>
          </div>
        </div>

        {/* Right: Availability stat bar */}
        <div className="w-full sm:w-48 flex flex-col items-start sm:items-end justify-center pl-19 sm:pl-0">
          <div className="text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone)] mb-1">
            {isSoldOut ? (
              <span className="text-[var(--color-danger)] font-semibold">Sold out</span>
            ) : (
              <span>
                <strong className="text-[var(--color-seat-mine)] font-bold">{event.availableSeats}</strong> of {event.totalSeats} seats left
              </span>
            )}
          </div>
          <div className="w-full">
            <StatBar
              total={event.totalSeats}
              available={event.availableSeats}
              held={event.heldSeats}
              booked={event.bookedSeats}
              heightClass="h-1"
            />
          </div>
        </div>
      </div>
    </Link>
  );
}
