/// <reference path="../types/ua-parser-js.d.ts" />
import { UAParser } from 'ua-parser-js';

// Run in the CONSUMER, not the redirect handler -- UA parsing + regex work is cheap but
// non-zero, and the redirect path's whole design principle (Phase 2/3) is "stay fast,
// push anything non-essential to the async side."
export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'bot' | 'unknown';

//  without this explicit check, the exact traffic this feature exists to
// catch would silently be counted as normal desktop clicks.
const BOT_UA_PATTERN = /bot|crawl|spider|python-requests|curl|wget|scrapy|headless/i;

export function classifyDevice(userAgent: string | undefined | null): DeviceType {
  if (!userAgent) return 'unknown';
  if (BOT_UA_PATTERN.test(userAgent)) return 'bot';

  const parsed = new UAParser(userAgent);
  const type = parsed.getDevice().type;
  if (type === 'mobile') return 'mobile';
  if (type === 'tablet') return 'tablet';
  return 'desktop'; // ua-parser-js leaves .type undefined for standard desktop UAs
}