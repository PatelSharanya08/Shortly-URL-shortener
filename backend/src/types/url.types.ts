import type { Tracking, Tags } from '../modules/business/tracking';
export interface UrlRecord extends Tags {
  workspace_id: string | null;
  campaign_id: string | null;
  id: string; // bigint comes back as string from pg to avoid precision loss
  short_code: string;
  long_url: string;
  // Was `string | null` before auth existed. db/schema.sql now declares urls.user_id NOT NULL
  // (every url now has an owner), so the type is tightened to match -- a UrlRecord with a
  // null user_id can no longer actually come out of the database.
  user_id: string;
  idempotency_key: string | null;
  created_at: Date;
  expires_at: Date | null;
}

export interface CreateShortUrlInput {
  campaign?: Omit<Tracking,"link_id">;
  longUrl: string;
  // New: set by url.controller.ts from req.userId (populated by the `authenticate`
  // middleware, now required on POST /shorten per url.routes.ts). Required, not optional
  // -- anonymous shortening is disabled, so there's no valid CreateShortUrlInput without it.
  userId: string;
  expiresAt?: string;
  idempotencyKey?: string;
}

export interface ShortUrlResponse {
  shortCode: string;
  shortUrl: string;
  longUrl: string;
  createdAt: string;
  expiresAt: string | null;
}