/**
 * Seat map geometry math per Design.md §6.2.
 * Produces a shallow parabola so rows visibly curve toward the stage,
 * and receding rows have increasing row gap.
 */

export interface CurveOffsetResult {
  seatYOffsetPx: number;
  rowYOffsetPx: number;
  rowGapPx: number;
}

/**
 * Calculates parabolic curve translateY offset and row gap bonus.
 *
 * @param rowIndex 0-indexed row index (0 is closest to stage, e.g. Row A)
 * @param seatIndex 0-indexed seat index in the row (0 to rowLength - 1)
 * @param rowLength total number of seats in the row
 */
export function curveOffset(
  rowIndex: number,
  seatIndex: number,
  rowLength: number
): CurveOffsetResult {
  // Find distance from the centre of the row
  const centre = (rowLength - 1) / 2;
  const seatOffsetFromCentre = seatIndex - centre;

  // Parabola curve per Design.md §6.2: pow(seatOffsetFromCentre, 2) * 0.06px
  const seatYOffsetPx = Number((Math.pow(seatOffsetFromCentre, 2) * 0.06).toFixed(2));

  // Row container offset: rowIndex * -0.5px
  const rowYOffsetPx = Number((rowIndex * -0.5).toFixed(2));

  // Base gap 6px, growing 1px per row as rows recede
  const rowGapPx = 6 + rowIndex;

  return {
    seatYOffsetPx,
    rowYOffsetPx,
    rowGapPx,
  };
}
