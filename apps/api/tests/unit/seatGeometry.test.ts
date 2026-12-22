import { describe, it, expect } from 'vitest';
import { curveOffset } from 'seatlock-shared';

describe('curveOffset geometry math (Design.md §6.2)', () => {
  it('calculates 0px seat offset for center seat in an odd row', () => {
    // 15 seats: index 7 is center
    const res = curveOffset(0, 7, 15);
    expect(res.seatYOffsetPx).toBe(0);
    expect(res.rowYOffsetPx).toBe(0);
    expect(res.rowGapPx).toBe(6);
  });

  it('calculates symmetrical parabolic curve for outer edges', () => {
    // 16 seats: center is 7.5
    // seat 0: offset = -7.5 -> (-7.5)^2 * 0.06 = 56.25 * 0.06 = 3.375 -> 3.38
    // seat 15: offset = 7.5 -> (7.5)^2 * 0.06 = 56.25 * 0.06 = 3.375 -> 3.38
    const left = curveOffset(0, 0, 16);
    const right = curveOffset(0, 15, 16);

    expect(left.seatYOffsetPx).toBe(3.38);
    expect(right.seatYOffsetPx).toBe(3.38);
    expect(left.seatYOffsetPx).toBe(right.seatYOffsetPx);
  });

  it('increases row gap as rows recede away from stage', () => {
    const row0 = curveOffset(0, 0, 16);
    const row5 = curveOffset(5, 0, 16);
    const row11 = curveOffset(11, 0, 16);

    expect(row0.rowGapPx).toBe(6);
    expect(row5.rowGapPx).toBe(11);
    expect(row11.rowGapPx).toBe(17);

    expect(row0.rowYOffsetPx).toBe(0);
    expect(row5.rowYOffsetPx).toBe(-2.5);
    expect(row11.rowYOffsetPx).toBe(-5.5);
  });
});
