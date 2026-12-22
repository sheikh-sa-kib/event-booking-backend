import crypto from 'node:crypto';

/**
 * Unambiguous alphabet excluding easily confused characters:
 * - 0 and O
 * - 1, I, and L
 * Size: 31 characters.
 * 31^8 = 852,891,037,441 combinations.
 */
export const UNAMBIGUOUS_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates a human-readable booking reference in the format BK-XXXX-XXXX
 * using cryptographically secure random values.
 */
export function generateBookingReference(): string {
  const chars: string[] = [];
  const alphabetLen = UNAMBIGUOUS_ALPHABET.length;

  for (let i = 0; i < 8; i++) {
    const idx = crypto.randomInt(0, alphabetLen);
    chars.push(UNAMBIGUOUS_ALPHABET.charAt(idx));
  }

  return `BK-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

const REFERENCE_REGEX = /^BK-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/;

/**
 * Validates whether a given string is a correctly formatted booking reference.
 */
export function isValidBookingReference(ref: string): boolean {
  return REFERENCE_REGEX.test(ref);
}
