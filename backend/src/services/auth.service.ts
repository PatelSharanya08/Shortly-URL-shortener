import { userRepository, EmailAlreadyExistsError } from '../repositories/user.repository';
import { hashPassword, verifyPassword } from '../utils/password';
import { signAccessToken } from '../config/jwt';
import { AuthUser } from '../types/auth.types';

export class InvalidCredentialsError extends Error {
  constructor() {
    super('Invalid email or password');
    this.name = 'InvalidCredentialsError';
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

// Basic inline validation for now -- fold into middleware/validate.ts once I can see its
// shape, same schema-based pattern you're presumably already using on POST /shorten.
function assertValidCredentials(email: string, password: string): void {
  if (!email || !EMAIL_RE.test(email)) {
    throw new Error('Invalid email format');
  }
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

export const authService = {
  async register(name: string, email: string, password: string): Promise<{ user: AuthUser; token: string }> {
    assertValidCredentials(email, password);
    const passwordHash = await hashPassword(password);
    // EmailAlreadyExistsError propagates from the repository's 23505 handling above;
    // let the controller map it to a 409, same as your idempotency conflict responses.
    const user = await userRepository.create(name, email, passwordHash);
    const token = signAccessToken({ userId: user.id, email: user.email });
    return { user, token };
  },

  async login(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const record = await userRepository.findByEmail(email);
    if (!record) {
      // Deliberately identical error/response for "no such user" and "wrong password" --
      // distinguishing them lets an attacker enumerate registered emails.
      throw new InvalidCredentialsError();
    }
    const passwordMatches = await verifyPassword(record.passwordHash, password);
    if (!passwordMatches) {
      throw new InvalidCredentialsError();
    }
    const token = signAccessToken({ userId: record.id, email: record.email });
    return { user: { id: record.id, name: record.name, email: record.email, createdAt: record.createdAt }, token };
  },
};

export { EmailAlreadyExistsError };