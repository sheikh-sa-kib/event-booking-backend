import React from 'react';
import { clsx } from 'clsx';

interface StatBarProps {
  total: number;
  available: number;
  held: number;
  booked: number;
  heightClass?: string;
  showLabels?: boolean;
}

export function StatBar({
  total,
  available,
  held,
  booked,
  heightClass = 'h-1',
  showLabels = false,
}: StatBarProps) {
  const safeTotal = total > 0 ? total : 1;
  const bookedPercent = Math.round((booked / safeTotal) * 100);
  const heldPercent = Math.round((held / safeTotal) * 100);
  const availablePercent = Math.max(0, 100 - bookedPercent - heldPercent);

  return (
    <div className="w-full flex flex-col gap-1.5 select-none">
      {/* 4px horizontal stacked bar */}
      <div
        className={clsx(
          'w-full bg-[var(--color-house-sunk)] rounded-[var(--radius-hw)] overflow-hidden flex',
          heightClass
        )}
      >
        {/* Booked / Sold */}
        {bookedPercent > 0 && (
          <div
            style={{ width: `${bookedPercent}%` }}
            className="bg-[var(--color-seat-gone)] opacity-80 transition-all duration-300"
            title={`Sold: ${booked} (${bookedPercent}%)`}
          />
        )}

        {/* Held */}
        {heldPercent > 0 && (
          <div
            style={{ width: `${heldPercent}%` }}
            className="bg-[var(--color-brass)] transition-all duration-300"
            title={`Held: ${held} (${heldPercent}%)`}
          />
        )}

        {/* Available */}
        {availablePercent > 0 && (
          <div
            style={{ width: `${availablePercent}%` }}
            className="bg-[var(--color-seat-mine)] transition-all duration-300"
            title={`Available: ${available} (${availablePercent}%)`}
          />
        )}
      </div>

      {/* Optional detail labels for dashboards */}
      {showLabels && (
        <div className="flex items-center justify-between text-[11px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)]">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--color-seat-mine)] inline-block" />
            {available} available
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--color-brass)] inline-block" />
            {held} held
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--color-seat-gone)] inline-block" />
            {booked} sold
          </span>
        </div>
      )}
    </div>
  );
}
