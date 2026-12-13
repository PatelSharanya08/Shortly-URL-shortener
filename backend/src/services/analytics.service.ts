import { clickEventRepository } from '../repositories/clickEvent.repository';
import { anomalyRepository } from '../repositories/anomaly.repository';

export class NotOwnedError extends Error {
  constructor() {
    super('You do not own this short URL');
    this.name = 'NotOwnedError';
  }
}

// Only these two intervals are supported by date_trunc usage in the repository --
// validated here (allowlist) before it ever reaches string-interpolated SQL.
const VALID_INTERVALS = ['hour', 'day'] as const;
type Interval = (typeof VALID_INTERVALS)[number];

/**
 * Every method takes userId (from req.userId, set by the authenticate middleware) and an
 * OPTIONAL shortCode. If shortCode is given, ownership is checked FIRST and a NotOwnedError
 * thrown before any aggregation runs -- fail closed, not "query and hope the join returns
 * nothing." If shortCode is omitted, results cover all of that user's URLs (already scoped
 * by the repository's user_id join).
 */
export const analyticsService = {
  async assertOwnership(userId: string, shortCode: string | undefined): Promise<void> {
    if (!shortCode) return; // no specific code named -- nothing to check yet
    const owned = await clickEventRepository.isOwnedByUser(shortCode, userId);
    if (!owned) throw new NotOwnedError();
  },

  async getSummary(userId: string, shortCode?: string) {
    await this.assertOwnership(userId, shortCode);
    const [devices, countries, referrers] = await Promise.all([
      clickEventRepository.getDeviceBreakdown(userId, shortCode),
      clickEventRepository.getCountryBreakdown(userId, shortCode),
      clickEventRepository.getReferrerBreakdown(userId, shortCode),
    ]);
    const totalClicks = devices.reduce((sum, d) => sum + d.clicks, 0);
    return { totalClicks, devices, countries, referrers };
  },

  async getTimeSeries(userId: string, interval: string, shortCode?: string) {
    if (!VALID_INTERVALS.includes(interval as Interval)) {
      throw new Error(`interval must be one of: ${VALID_INTERVALS.join(', ')}`);
    }
    await this.assertOwnership(userId, shortCode);
    return clickEventRepository.getTimeSeries(userId, interval as Interval, shortCode);
  },

  async getAnomalies(userId: string, limit = 50) {
    // Anomalies aren't scoped to a single shortCode -- they're scoped to "did this
    // flagged IP hit ANY of my URLs", since a bot IP typically scrapes several links.
    return anomalyRepository.getAnomaliesForUser(userId, limit);
  },
};