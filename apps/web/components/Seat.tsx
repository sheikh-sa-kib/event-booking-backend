import React, { memo, useState } from 'react';
import { clsx } from 'clsx';

export type SeatStatus = 'available' | 'held_by_me' | 'held' | 'booked';

export interface SeatData {
  id: string;
  label: string;
  rowLabel: string;
  seatNumber: number;
  section: string;
  priceCents: number;
  status: SeatStatus;
}

interface SeatProps {
  seat: SeatData;
  isSelected: boolean;
  isJustTaken?: boolean;
  isPending?: boolean;
  onToggle: (seat: SeatData) => void;
  ariaRowIndex: number;
  ariaColIndex: number;
}

export const Seat = memo(function Seat({
  seat,
  isSelected,
  isJustTaken = false,
  isPending = false,
  onToggle,
  ariaRowIndex,
  ariaColIndex,
}: SeatProps) {
  const [isHovered, setIsHovered] = useState(false);
  const formattedPrice = `৳${(seat.priceCents / 100).toLocaleString('en-US')}`;

  const isSold = seat.status === 'booked';
  const isHeldByOther = seat.status === 'held';
  const isHeldByMe = seat.status === 'held_by_me';
  const isAvailable = seat.status === 'available';

  const isInteractive = isAvailable || isSelected;

  const handleClick = () => {
    if (isInteractive && !isPending) {
      onToggle(seat);
    }
  };

  const statusLabel = isSold
    ? 'sold'
    : isHeldByOther
      ? 'held by someone else'
      : isHeldByMe
        ? 'held by you'
        : isSelected
          ? 'selected'
          : 'available';

  return (
    <div
      className="relative p-[5px] flex items-center justify-center select-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <button
        type="button"
        role="gridcell"
        aria-rowindex={ariaRowIndex}
        aria-colindex={ariaColIndex}
        aria-selected={isSelected}
        aria-label={`Row ${seat.rowLabel} seat ${seat.seatNumber}, ${formattedPrice}, ${statusLabel}`}
        disabled={!isInteractive}
        onClick={handleClick}
        className={clsx(
          // Base dimensions: 22px visual square, 2px radius
          'relative w-[22px] h-[22px] rounded-[var(--radius-hw)] flex items-center justify-center transition-all duration-150 text-[10px] font-[family-name:var(--font-register)] font-semibold cursor-pointer',

          // Available
          isAvailable &&
            !isSelected &&
            'border border-[var(--color-bone-faint)] bg-transparent hover:bg-[rgba(241,237,230,0.08)] hover:border-[var(--color-brass)]',

          // Selected
          isSelected &&
            'bg-[var(--color-brass)] text-[var(--color-house)] border-none -translate-y-[2px] shadow-sm',

          // Held by me (perforated bottom edge)
          isHeldByMe &&
            !isSelected &&
            'bg-[var(--color-seat-mine)] text-[var(--color-house)] seat-perforated-edge border-none cursor-default',

          // Held by others (dimmed, no hole)
          isHeldByOther && 'bg-[var(--color-seat-gone)] text-transparent border-none cursor-not-allowed opacity-75',

          // Sold (dimmed + punched hole knocked out)
          isSold && 'bg-[var(--color-seat-gone)] text-transparent border-none seat-punched-hole cursor-not-allowed opacity-60',

          // Pending in-flight mutation
          isPending && 'border-2 border-dashed border-[var(--color-brass)] bg-[rgba(200,149,46,0.15)] text-[var(--color-brass-bright)]',

          // Just taken crimson pulse
          isJustTaken && 'pulse-taken'
        )}
      >
        {/* Seat number display */}
        {isSelected ? (
          <span>{seat.seatNumber}</span>
        ) : isHeldByMe ? (
          <span>{seat.seatNumber}</span>
        ) : isHovered && isAvailable ? (
          <span className="text-[var(--color-bone)] text-[9px]">{seat.seatNumber}</span>
        ) : null}
      </button>

      {/* Tooltip anchored above seat */}
      {isHovered && (
        <div
          role="tooltip"
          className="absolute bottom-full mb-1.5 px-2 py-0.5 bg-[var(--color-house-raised)] border border-[var(--color-bone-faint)] rounded-[var(--radius-hw)] shadow-lg pointer-events-none z-30 whitespace-nowrap"
        >
          <span className="font-[family-name:var(--font-register)] text-[11px] text-[var(--color-bone)]">
            {seat.label} · <span className="text-[var(--color-brass-bright)] font-semibold">{formattedPrice}</span>
          </span>
        </div>
      )}
    </div>
  );
});
