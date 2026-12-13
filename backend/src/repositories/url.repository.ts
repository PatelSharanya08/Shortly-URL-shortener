import { IdempotencyConflictError } from '../utils/idempotency';
import { pool } from '../config/db';
import { UrlRecord } from '../types/url.types';

export class UrlRepository {
  async create(params: {
    campaign?: import('../types/url.types').CreateShortUrlInput['campaign'];
    id: bigint;
    shortCode: string;
    longUrl: string;
    userId: string; // UUID of the owner; urls.user_id is NOT NULL (see db/schema.sql)
    expiresAt: string | null;
    idempotencyKey?: string | null;
  }): Promise<UrlRecord> {
    try {
      const result = await pool.query<UrlRecord>(
        `INSERT INTO urls (id, short_code, long_url, user_id, expires_at, idempotency_key,workspace_id,campaign_id,utm_source,utm_medium,utm_campaign,utm_term,utm_content)
         VALUES ($1, $2, $3, $4, $5, $6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          params.id.toString(),
          params.shortCode,
          params.longUrl,
          params.userId,
          params.expiresAt,
          params.idempotencyKey ?? null,
          params.campaign?.workspace_id,
          params.campaign?.campaign_id,
          params.campaign?.utm_source,
          params.campaign?.utm_medium,
          params.campaign?.utm_campaign,
          params.campaign?.utm_term,
          params.campaign?.utm_content,
        ],
      );
      return result.rows[0];
    } catch (err) {
      // 23505 = unique_violation. If it's the idempotency_key constraint,
      // this means a prior request with the same key already succeeded
      // (e.g. Redis lost the lock/cache and let a duplicate through).
      // Return the original row instead of failing the retry.
      const pgErr = err as { code?: string; constraint?: string };
      if (
        pgErr.code === '23505' &&
        pgErr.constraint === 'idx_urls_idempotency_key' &&
        params.idempotencyKey
      ) {
        const existing = await this.findByIdempotencyKey(params.idempotencyKey);
        if (existing) {
          if (
            existing.user_id !== params.userId ||
            existing.long_url !== params.longUrl ||
            (existing.expires_at?.getTime() ?? null) !==
              (params.expiresAt ? Date.parse(params.expiresAt) : null)
          ) {
            throw new IdempotencyConflictError('Key already used for a different request.');
          }
          return existing;
        }
      }
      throw err;
    }
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<UrlRecord | null> {
    const result = await pool.query<UrlRecord>('SELECT * FROM urls WHERE idempotency_key = $1', [
      idempotencyKey,
    ]);
    return result.rows[0] ?? null;
  }

  async findByShortCode(shortCode: string): Promise<UrlRecord | null> {
    const result = await pool.query<UrlRecord>('SELECT * FROM urls WHERE short_code = $1', [
      shortCode,
    ]);
    return result.rows[0] ?? null;
  }
}

export const urlRepository = new UrlRepository();
