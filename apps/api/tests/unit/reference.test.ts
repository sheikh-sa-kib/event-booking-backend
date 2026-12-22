import { describe, it, expect } from 'vitest';
import { generateBookingReference, isValidBookingReference, UNAMBIGUOUS_ALPHABET } from '../../src/domain/reference.js';

describe('Booking Reference Generator (Tracker.md T5.2)', () => {
  it('generates 100k references with zero collisions and zero ambiguous characters (0, O, I, L, 1)', () => {
    const COUNT = 100_000;
    const seen = new Set<string>();
    const forbiddenRegex = /[0OIL1]/;

    for (let i = 0; i < COUNT; i++) {
      const ref = generateBookingReference();

      // Invariant 1: Valid structure BK-XXXX-XXXX
      expect(isValidBookingReference(ref)).toBe(true);

      // Invariant 2: Never contain forbidden characters (0, O, I, L, 1)
      expect(forbiddenRegex.test(ref)).toBe(false);

      // Invariant 3: Zero collisions across 100k generated samples
      expect(seen.has(ref)).toBe(false);
      seen.add(ref);
    }

    expect(seen.size).toBe(COUNT);
  });
});
