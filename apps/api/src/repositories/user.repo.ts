import { getPool } from '../db/pool.js';
import type { User } from 'seatlock-shared';

const USER_COLUMNS = 'id, email, name, role, created_at AS "createdAt", updated_at AS "updatedAt"';

export interface UserWithPasswordHash extends User {
  password_hash: string;
}

export const userRepo = {
  async findById(id: string): Promise<User | null> {
    const pool = getPool();
    const res = await pool.query(
      `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
      [id]
    );
    return (res.rows[0] as User) ?? null;
  },

  async findByEmail(email: string): Promise<UserWithPasswordHash | null> {
    const pool = getPool();
    const res = await pool.query(
      `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
      [email]
    );
    return (res.rows[0] as UserWithPasswordHash) ?? null;
  },

  async create(user: { email: string; name: string; passwordHash: string; role?: string }): Promise<User> {
    const pool = getPool();
    const role = user.role ?? 'buyer';
    const res = await pool.query(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING ${USER_COLUMNS}`,
      [user.email, user.name, user.passwordHash, role]
    );
    return res.rows[0] as User;
  },
};
