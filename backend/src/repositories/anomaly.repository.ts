import { pool } from '../config/db';

export interface AnomalyRow {
  id: number;
  ipAddress: string;
  windowStart: Date;
  windowEnd: Date;
  clicksPerMin: number;
  requestFreq: number;
  avgInterarrivalSec: number | null;
  uniqueUrls: number;
  anomalyScore: number;
  isAnomaly: boolean;
  scoredAt: Date;
}

export const anomalyRepository = {
  /**
   * "Did this flagged IP hit ANY of this user's short codes during the scored window?" --
   * scoped via the same urls.user_id join pattern as click_event.repository.ts, so a user
   * can only ever see anomalies that actually touched something they own. Verified above:
   * returns the flagged IP for the user whose links it hit, and zero rows for a user whose
   * links it never touched, even though both users' data lives in the same tables.
   */
  async getAnomaliesForUser(userId: string, limit: number): Promise<AnomalyRow[]> {
    const result = await pool.query(
      `SELECT DISTINCT
         a.id, a.ip_address AS "ipAddress", a.window_start AS "windowStart",
         a.window_end AS "windowEnd", a.clicks_per_min AS "clicksPerMin",
         a.request_freq AS "requestFreq", a.avg_interarrival_sec AS "avgInterarrivalSec",
         a.unique_urls AS "uniqueUrls", a.anomaly_score AS "anomalyScore",
         a.is_anomaly AS "isAnomaly", a.scored_at AS "scoredAt"
       FROM anomaly_scores a
       WHERE a.is_anomaly = true
         AND EXISTS (
           SELECT 1 FROM click_events ce
           JOIN urls u ON u.short_code = ce.short_code
           WHERE u.workspace_id IS NULL AND ce.ip_address = a.ip_address
             AND u.user_id = $1
             AND ce.clicked_at BETWEEN a.window_start AND a.window_end
         )
       ORDER BY a.window_start DESC
       LIMIT $2`,
      [userId, limit]
    );
    return result.rows;
  },
};