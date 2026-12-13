import { randomUUID } from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from './env';
import { JwtPayload } from '../types/auth.types';

// Now goes through env.ts rather than reading process.env directly -- matches this
// project's one established convention for config: every required value is validated
// once, at boot, via env.ts's required() helper, so a missing JWT_SECRET fails loudly on
// startup (same as a missing DB_HOST or KAFKA_BROKERS) instead of surfacing later as a
// confusing runtime error on the first login attempt. Verified: boots cleanly with both
// vars set, throws "Missing required environment variable: JWT_SECRET" at import time
// when JWT_SECRET is absent.

export function signAccessToken(payload: JwtPayload): string {
  // @types/jsonwebtoken types expiresIn as a branded string (StringValue) | number, not a
  // bare `string` -- env.jwt.expiresIn is always `string` (required() returns string), so
  // this cast is necessary and safe as long as the env var is one of jwt's accepted
  // formats ("24h", "7d", etc). A malformed value throws at sign() time, not silently.
  return jwt.sign(payload, env.jwt.secret, {
    jwtid:randomUUID(),
    expiresIn: env.jwt.expiresIn as SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): JwtPayload & {exp:number} {
  // Throws JsonWebTokenError (bad signature/malformed) or TokenExpiredError -- both are
  // caught in middleware/authenticate.ts and turned into a clean 401, never a 500.
  return jwt.verify(token, env.jwt.secret) as JwtPayload & {exp:number};
}