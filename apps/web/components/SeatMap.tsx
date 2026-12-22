'use client';

import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import { Seat, SeatData } from './Seat';
import { StageBar } from './StageBar';
import { curveOffset } from '@/lib/seatGeometry';

interface SeatMapProps {
  seats: SeatData[];
  selectedSeatIds: string[];
  justTakenSeatIds?: string[];
  onToggleSeat: (seat: SeatData) => void;
  isPending?: boolean;
}

export function SeatMap({
  seats,
  selectedSeatIds,
  justTakenSeatIds = [],
  onToggleSeat,
  isPending = false,
}: SeatMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [focusedCoord, setFocusedCoord] = useState<{ row: number; col: number } | null>(null);

  // Group seats by rowLabel
  const rows = useMemo(() => {
    const rowMap = new Map<string, SeatData[]>();
    for (const seat of seats) {
      if (!rowMap.has(seat.rowLabel)) {
        rowMap.set(seat.rowLabel, []);
      }
      rowMap.get(seat.rowLabel)!.push(seat);
    }

    // Sort rows alphabetically (A, B, C...)
    const sortedRowLabels = Array.from(rowMap.keys()).sort();
    return sortedRowLabels.map((label) => {
      const rowSeats = rowMap.get(label)!;
      // Sort seats by seatNumber ascending
      rowSeats.sort((a, b) => a.seatNumber - b.seatNumber);
      return {
        label,
        seats: rowSeats,
      };
    });
  }, [seats]);

  // Keyboard grid navigation (Arrow keys, Home, End, Enter, Space)
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!focusedCoord) return;
      const { row, col } = focusedCoord;
      const totalRows = rows.length;
      if (totalRows === 0) return;
      const currentRowSeats = rows[row]?.seats || [];
      const totalCols = currentRowSeats.length;

      let newRow = row;
      let newCol = col;

      switch (e.key) {
        case 'ArrowUp':
          e.preventDefault();
          newRow = Math.max(0, row - 1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          newRow = Math.min(totalRows - 1, row + 1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          newCol = Math.max(0, col - 1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          newCol = Math.min(totalCols - 1, col + 1);
          break;
        case 'Home':
          e.preventDefault();
          newCol = 0;
          break;
        case 'End':
          e.preventDefault();
          newCol = totalCols - 1;
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          const targetSeat = currentRowSeats[col];
          if (targetSeat && targetSeat.status === 'available') {
            onToggleSeat(targetSeat);
          }
          return;
        default:
          return;
      }

      // Ensure new column is within bounds of target row
      const targetRowSeats = rows[newRow]?.seats || [];
      newCol = Math.min(newCol, Math.max(0, targetRowSeats.length - 1));
      setFocusedCoord({ row: newRow, col: newCol });
    },
    [focusedCoord, rows, onToggleSeat]
  );

  // Set initial focus to center seat on load if not set
  useEffect(() => {
    if (!focusedCoord && rows.length > 0) {
      const midRow = Math.floor(rows.length / 2);
      const midCol = Math.floor((rows[midRow]?.seats.length || 0) / 2);
      setFocusedCoord({ row: midRow, col: midCol });
    }
  }, [rows, focusedCoord]);

  // Reset scroll view on mobile pan
  const handleResetView = () => {
    if (containerRef.current) {
      containerRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  };

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const justTakenSet = useMemo(() => new Set(justTakenSeatIds), [justTakenSeatIds]);

  return (
    <div className="w-full flex flex-col items-center select-none">
      {/* Mobile view controls */}
      <div className="md:hidden w-full flex justify-end px-4 py-1">
        <button
          type="button"
          onClick={handleResetView}
          className="text-[11px] font-[family-name:var(--font-register)] text-[var(--color-brass)] hover:underline"
        >
          Reset view
        </button>
      </div>

      {/* Overflow container for horizontal pan on small devices */}
      <div
        ref={containerRef}
        className="w-full overflow-x-auto pb-6 scrollbar-thin scrollbar-thumb-[var(--color-house-raised)]"
        tabIndex={0}
        role="grid"
        aria-label="Auditorium Seating Grid"
        onKeyDown={handleKeyDown}
      >
        <div className="min-w-[760px] max-w-4xl mx-auto px-4 flex flex-col items-center">
          <StageBar />

          {/* Seating rows */}
          <div className="w-full flex flex-col items-center pt-2">
            {rows.map((rowObj, rowIndex) => {
              const rowLength = rowObj.seats.length;
              const { rowYOffsetPx, rowGapPx } = curveOffset(rowIndex, 0, rowLength);
              const halfAisle = Math.floor(rowLength / 2);

              return (
                <div
                  key={rowObj.label}
                  role="row"
                  aria-rowindex={rowIndex + 1}
                  style={{
                    transform: `translateY(${rowYOffsetPx}px)`,
                    marginBottom: `${rowGapPx}px`,
                  }}
                  className="flex items-center justify-center transition-transform duration-150"
                >
                  {/* Left row label */}
                  <span className="w-6 text-right pr-2 text-[12px] font-[family-name:var(--font-register)] font-bold text-[var(--color-bone-faint)]">
                    {rowObj.label}
                  </span>

                  {/* Seat row with middle aisle gap */}
                  <div className="flex items-center">
                    {rowObj.seats.map((seat, seatIndex) => {
                      const { seatYOffsetPx } = curveOffset(rowIndex, seatIndex, rowLength);
                      const isAisle = seatIndex === halfAisle;

                      return (
                        <React.Fragment key={seat.id}>
                          {/* Aisle gap between halves */}
                          {isAisle && <div className="w-6" aria-hidden="true" />}

                          <div style={{ transform: `translateY(${seatYOffsetPx}px)` }}>
                            <Seat
                              seat={seat}
                              isSelected={selectedSet.has(seat.id)}
                              isJustTaken={justTakenSet.has(seat.id)}
                              isPending={isPending}
                              onToggle={onToggleSeat}
                              ariaRowIndex={rowIndex + 1}
                              ariaColIndex={seatIndex + 1}
                            />
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {/* Right row label */}
                  <span className="w-6 text-left pl-2 text-[12px] font-[family-name:var(--font-register)] font-bold text-[var(--color-bone-faint)]">
                    {rowObj.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Seat status legend per Design.md §6.1 & §6.3 */}
          <div className="mt-8 pt-4 border-t border-[var(--color-house-raised)] flex flex-wrap items-center justify-center gap-6 text-[12px] font-[family-name:var(--font-register)] text-[var(--color-bone-dim)]">
            <div className="flex items-center gap-2">
              <div className="w-[18px] h-[18px] rounded-[var(--radius-hw)] border border-[var(--color-bone-faint)]" />
              <span>Available</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-[18px] h-[18px] rounded-[var(--radius-hw)] bg-[var(--color-brass)] text-[var(--color-house)] flex items-center justify-center text-[10px] font-bold">
                ✓
              </div>
              <span>Selected</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-[18px] h-[18px] rounded-[var(--radius-hw)] bg-[var(--color-seat-mine)] seat-perforated-edge" />
              <span>Held by you</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-[18px] h-[18px] rounded-[var(--radius-hw)] bg-[var(--color-seat-gone)] opacity-75" />
              <span>Held by others</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-[18px] h-[18px] rounded-[var(--radius-hw)] bg-[var(--color-seat-gone)] opacity-60 relative seat-punched-hole" />
              <span>Sold</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
