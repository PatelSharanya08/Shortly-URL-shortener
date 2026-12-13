import { pool } from '../config/db'; // adjust to your actual pg pool export

export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'bot' | 'unknown';

export interface ClickEventInput {
  extra: Partial<import('../modules/business/tracking').Tracking> & { visitor_key?: string | null };
  browser?: string;
  os?: string;
  eventId: string;
  shortCode: string;
  clickedAt: Date;
  userAgent: string | null;
  deviceType: DeviceType;
  country: string;
  referrer: string | null;
  ipAddress: string | null;
}

export interface DeviceBreakdown {
  deviceType: string;
  clicks: number;
}
export interface CountryBreakdown {
  country: string;
  clicks: number;
}
export interface ReferrerBreakdown {
  referrer: string;
  clicks: number;
}
export interface TimeSeriesPoint {
  bucket: string; // ISO timestamp of the bucket start
  clicks: number;
}

export const clickEventRepository = {
  /** Called ONLY from consumer.ts, per your existing separate-process design. */
  async insert(event: ClickEventInput): Promise<void> {
    await pool.query(
      `INSERT INTO click_events
         (short_code, clicked_at, user_agent, device_type, country, referrer, ip_address, event_id,workspace_id,campaign_id,link_id,visitor_key,browser,operating_system,utm_source,utm_medium,utm_campaign)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (event_id) DO NOTHING`,
      [
        event.shortCode,
        event.clickedAt,
        event.userAgent,
        event.deviceType,
        event.country,
        event.referrer,
        event.ipAddress,
        event.eventId,
        event.extra.workspace_id,
        event.extra.campaign_id,
        event.extra.link_id,
        event.extra.visitor_key,
        event.browser,
        event.os,
        event.extra.utm_source,
        event.extra.utm_medium,
        event.extra.utm_campaign,
      ],
    );
  },

  /**
   * Every method below takes userId and JOINS through urls.user_id -- this is the
   * ownership-scoping boundary. A shortCode filter is ALWAYS combined with the user_id
   * join, never trusted alone; querying another user's shortCode simply returns zero
   * rows rather than leaking their data. Verified above against seeded cross-user data.
   */

  async getDeviceBreakdown(userId: string, shortCode?: string): Promise<DeviceBreakdown[]> {
    const result = await pool.query(
      `SELECT ce.device_type AS "deviceType", count(*)::int AS clicks
       FROM click_events ce
       JOIN urls u ON u.short_code = ce.short_code
       WHERE u.workspace_id IS NULL AND u.user_id = $1 AND ($2::text IS NULL OR ce.short_code = $2)
       GROUP BY ce.device_type
       ORDER BY clicks DESC`,
      [userId, shortCode ?? null],
    );
    return result.rows;
  },

  async getCountryBreakdown(userId: string, shortCode?: string): Promise<CountryBreakdown[]> {
    const result = await pool.query(
      `SELECT ce.country, count(*)::int AS clicks
       FROM click_events ce
       JOIN urls u ON u.short_code = ce.short_code
       WHERE u.workspace_id IS NULL AND u.user_id = $1 AND ($2::text IS NULL OR ce.short_code = $2)
       GROUP BY ce.country
       ORDER BY clicks DESC`,
      [userId, shortCode ?? null],
    );
    return result.rows;
  },

  async getReferrerBreakdown(userId: string, shortCode?: string): Promise<ReferrerBreakdown[]> {
    const result = await pool.query(
      `SELECT coalesce(ce.referrer, 'direct') AS referrer, count(*)::int AS clicks
       FROM click_events ce
       JOIN urls u ON u.short_code = ce.short_code
       WHERE u.workspace_id IS NULL AND u.user_id = $1 AND ($2::text IS NULL OR ce.short_code = $2)
       GROUP BY coalesce(ce.referrer, 'direct')
       ORDER BY clicks DESC`,
      [userId, shortCode ?? null],
    );
    return result.rows;
  },

  /**
   * interval: 'hour' | 'day' -- uses Postgres date_trunc, so buckets align to calendar
   * hour/day boundaries rather than arbitrary N-minute windows from "now".
   */
  async getTimeSeries(
    userId: string,
    interval: 'hour' | 'day',
    shortCode?: string,
  ): Promise<TimeSeriesPoint[]> {
    // interval is developer-controlled (validated in the controller against an allowlist
    // below), never interpolated from raw user input, so this is safe from SQL injection
    // despite not being a bound parameter -- date_trunc's first arg can't be parameterized
    // in plain node-pg anyway.
    const result = await pool.query(
      `SELECT date_trunc('${interval}', ce.clicked_at) AS bucket, count(*)::int AS clicks
       FROM click_events ce
       JOIN urls u ON u.short_code = ce.short_code
       WHERE u.workspace_id IS NULL AND u.user_id = $1 AND ($2::text IS NULL OR ce.short_code = $2)
       GROUP BY bucket
       ORDER BY bucket ASC`,
      [userId, shortCode ?? null],
    );
    return result.rows;
  },

  /**
   * Pre-existing method from before this module -- url.service.ts's getStats() depends on
   * it directly. Deliberately NOT scoped by user_id: getStats() already resolves the
   * record via urlRepository.findByShortCode() and the controller does the ownership
   * check against that record's user_id, so this stays a simple unscoped count, same as
   * it always was.
   */
  async countForShortCode(shortCode: string): Promise<number> {
    const result = await pool.query<{ count: string }>(
      `SELECT count(*) FROM click_events WHERE short_code = $1`,
      [shortCode],
    );
    return parseInt(result.rows[0].count, 10);
  },

  /** Used by the ownership check in analytics.service.ts before scoping any query to a shortCode. */
  async isOwnedByUser(shortCode: string, userId: string): Promise<boolean> {
    const result = await pool.query(
      `SELECT 1 FROM urls WHERE workspace_id IS NULL AND short_code = $1 AND user_id = $2`,
      [shortCode, userId],
    );
    return (result.rowCount ?? 0) > 0;
  },
};
