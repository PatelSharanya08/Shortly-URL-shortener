import geoip from 'geoip-lite';

export function lookupCountry(ipAddress: string | undefined | null): string {
  if (!ipAddress) return 'unknown';

  const result = geoip.lookup(ipAddress);
  return result?.country ?? 'unknown';
}