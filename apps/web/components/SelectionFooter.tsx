'use client';

import React from 'react';
import { SelectedSeat } from '@/lib/store';

interface SelectionFooterProps {
  selectedSeats: SelectedSeat[];
  onHold: () => void;
  onClear: () => void;
  isPending?: boolean;
}

export function SelectionFooter({
  selectedSeats,
  onHold,
  onClear,
  isPending = false,
}: SelectionFooterProps) {
  if (selectedSeats.length === 0) {
    return null;
  }

  const totalCents = selectedSeats.reduce((sum, s) => sum + s.priceCents, 0);
  const formattedTotal = `৳${(totalCents / 100).toLocaleString('en-US')}`;
  const seatLabels = selectedSeats.map((s) => s.label).join(', ');
  const seatCount = selectedSeats.length;

  return (
    <aside
      aria-label="Current seat selection"
      className="sticky bottom-0 left-0 right-0 z-40 bg-[var(--color-house-raised)] border-t border-[var(--color-brass)] shadow-2xl backdrop-blur-md transition-transform duration-300 ease-out translate-y-0"
    >
      {/* Top 1px sweep line when mutating in flight — zero spinners per design rules */}
      {isPending && <div className="sweep-line w-full h-[2px]" />}

      <div className="max-w-4xl mx-auto px-4 py-3 sm:py-4 flex flex-col sm:flex-row items-center justify-between gap-4">
        {/* Selection description */}
        <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 text-center sm:text-left">
          <div className="font-[family-name:var(--font-register)] text-[14px] text-[var(--color-bone)] font-semibold">
            {seatCount} {seatCount === 1 ? 'seat' : 'seats'}
            <span className="text-[var(--color-bone-dim)] font-normal ml-2">({seatLabels})</span>
          </div>
          <div className="font-[family-name:var(--font-register)] text-[16px] text-[var(--color-brass-bright)] font-bold">
            {formattedTotal} <span className="text-[12px] text-[var(--color-bone-dim)] font-normal">total</span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={onClear}
            disabled={isPending}
            className="px-3 py-1.5 text-[12px] font-[family-name:var(--font-interface)] text-[var(--color-bone-dim)] hover:text-[var(--color-bone)] transition-colors cursor-pointer disabled:opacity-50"
          >
            Clear
          </button>

          <button
            type="button"
            onClick={onHold}
            disabled={isPending}
            className="w-full sm:w-auto px-6 py-2.5 bg-[var(--color-brass)] hover:bg-[var(--color-brass-bright)] text-[var(--color-house)] font-[family-name:var(--font-interface)] text-[14px] font-semibold rounded-[var(--radius-hw)] transition-all cursor-pointer disabled:opacity-50 shadow-md hover:shadow-lg active:translate-y-0.5"
          >
            {isPending ? 'Holding seats…' : `Hold ${seatCount} ${seatCount === 1 ? 'seat' : 'seats'}`}
          </button>
        </div>
      </div>
    </aside>
  );
}
