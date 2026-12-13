import { pool } from '../config/db'; // adjust to your actual pg pool export name/path
import { AuthUser } from '../types/auth.types';

export class EmailAlreadyExistsError extends Error {
  constructor(email: string) {
    super(`Email already registered: ${email}`);
    this.name = 'EmailAlreadyExistsError';
  }
}

interface UserRow {
  name: string;
  id: string; // UUID
  email: string;
  password_hash: string;
  created_at: Date;
}

function toAuthUser(row: UserRow): AuthUser {
  return { name: row.name, id: row.id, email: row.email, createdAt: row.created_at };
}

export const userRepository = {
  async create(name: string, email: string, passwordHash: string): Promise<AuthUser> {
    try {
      const result = await pool.query<UserRow>(
        `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)
         RETURNING id, name, email, password_hash, created_at`,
        [email, passwordHash, name]
      );
      return toAuthUser(result.rows[0]);
    } catch (err: any) {
      // Same pattern as idempotency's unique_violation handling on idempotency_key.
      if (err.code === '23505') {
        throw new EmailAlreadyExistsError(email);
      }
      throw err;
    }
  },

  async findByEmail(email: string): Promise<(AuthUser & { passwordHash: string }) | null> {
    const result = await pool.query<UserRow>(
      `SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1`,
      [email]
    );
    if (result.rows.length === 0) return null;
    const row = result.rows[0];
    return { ...toAuthUser(row), passwordHash: row.password_hash };
  },
};