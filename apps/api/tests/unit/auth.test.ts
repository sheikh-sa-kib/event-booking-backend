import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, signToken, verifyToken } from '../../src/services/auth.service.js';
import type { User } from 'seatlock-shared';

describe('auth.service', () => {
  it('hashes and verifies passwords with argon2id', async () => {
    const plain = 'demo-super-secret-password';
    const hash = await hashPassword(plain);

    expect(hash).toMatch(/^\$argon2id\$/);

    const isMatch = await verifyPassword(hash, plain);
    expect(isMatch).toBe(true);

    const wrongMatch = await verifyPassword(hash, 'wrong-password-123');
    expect(wrongMatch).toBe(false);
  });

  it('signs and verifies JWT tokens', () => {
    const user: User = {
      id: '0191eb70-1111-7000-8000-000000000001',
      email: 'test@seatlock.test',
      name: 'Test User',
      role: 'buyer',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const token = signToken(user);
    expect(typeof token).toBe('string');
    expect(token.split('.')).toHaveLength(3);

    const payload = verifyToken(token);
    expect(payload.userId).toBe(user.id);
    expect(payload.email).toBe(user.email);
    expect(payload.role).toBe(user.role);
  });
});
