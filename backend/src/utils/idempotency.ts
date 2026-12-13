import { randomUUID } from 'crypto';
import { redis } from '../config/redis';

const LOCK_TTL_SECONDS = 30; // generous ceiling for how long a request should take to process
const RESULT_TTL_SECONDS = 24 * 60 * 60; // how long a completed response can be replayed

const release = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end";
const complete = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) end";

export class IdempotencyConflictError extends Error {
  constructor(message = 'A request with this key is already in progress.') {
    super(message);
    this.name = 'IdempotencyConflictError';
  }
}

function redisKey(idempotencyKey: string): string {
  return `idempotency:v2:${idempotencyKey}`;
}

/**
 * Wraps a handler with idempotency-key protection.
 *
 * - First request with a given key: acquires a Redis lock (SET NX),
 *   runs the handler, caches the result for future replays.
 * - Concurrent duplicate (same key, still in flight): throws
 *   IdempotencyConflictError instead of racing into the DB.
 * - Retry after completion: returns the cached result, replayed = true,
 *   without re-running the handler at all.
 * - If Redis itself is unreachable: fails OPEN — runs the handler
 *   directly, relying on the DB unique constraint as the backstop.
 *   A Redis outage should degrade protection, not block all writes.
 */
export async function withIdempotency<T>(
  idempotencyKey: string,
  fingerprint: string,
  handler: () => Promise<T>
): Promise<{ result: T; replayed: boolean }> {
  const key = redisKey(idempotencyKey);

  const lock = JSON.stringify({ token: randomUUID(), fingerprint });
  let acquired: string | null;
  try {
    acquired = await redis.set(key, lock, 'EX', LOCK_TTL_SECONDS, 'NX');
  } catch (err) {
    console.error('Redis unavailable for idempotency check, proceeding without lock:', (err as Error).message);
    const result = await handler();
    return { result, replayed: false };
  }

  if (acquired === 'OK') {
    try {
      const result = await handler();
      try {
        await redis.eval(complete, 1, key, lock, JSON.stringify({ result, fingerprint }), RESULT_TTL_SECONDS);
      } catch (err) {
        console.error('Failed to cache idempotent result (non-fatal):', (err as Error).message);
      }
      return { result, replayed: false };
    } catch (err) {
      // Release the lock so a genuine retry after a failure can go through.
      await redis.eval(release, 1, key, lock).catch(() => {});
      throw err;
    }
  }

  // Someone else holds (or held) this key.
  const existing = await redis.get(key).catch(() => null);

  if (existing === null) {
    throw new IdempotencyConflictError();
  }

  const state = JSON.parse(existing);
  if (state.fingerprint !== fingerprint) throw new IdempotencyConflictError('Key already used for a different request.');
  if (state.token) throw new IdempotencyConflictError();
  return { result: state.result as T, replayed: true };
}