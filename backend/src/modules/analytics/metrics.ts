// Monetary fields are complete only when every relevant observation has a
// value in the reporting currency. An empty monetary input yields NULL.
function money(predicate: string) {
  return `CASE WHEN bool_and(amount IS NOT NULL AND currency IS NOT DISTINCT FROM reporting_currency)
    FILTER (WHERE ${predicate}) THEN sum(amount) FILTER (WHERE ${predicate}) END`;
}
const purchase = "kind='conversion' AND lower(event_type)='purchase'";
export const aggregateFields = `
 count(*) FILTER (WHERE kind='click') AS clicks,
 count(*) FILTER (WHERE kind='click' AND lower(trim(utm_medium)) IN ('cpc','ppc','paid','paid_social','paid_search','paid_display')) AS paid_tagged_clicks,
 CASE WHEN count(*) FILTER (WHERE kind='click' AND visitor_key IS NULL)=0
      THEN count(DISTINCT visitor_key) END AS unique_visitors,
 count(*) FILTER (WHERE kind='conversion') AS conversions,
 count(*) FILTER (WHERE kind='conversion' AND attributed) AS attributed_conversions,
 count(*) FILTER (WHERE ${purchase}) AS purchases,
 count(*) FILTER (WHERE ${purchase} AND attributed) AS attributed_purchases,
 ${money("kind='conversion'")} AS conversion_value,
 ${money(purchase)} AS revenue,
 ${money(purchase + ' AND attributed')} AS attributed_revenue,
 ${money("kind='spend'")} AS spend`;

export const metricNames = [
  'clicks',
  'paidTaggedClicks',
  'uniqueVisitors',
  'conversions',
  'attributedConversions',
  'purchases',
  'attributedPurchases',
  'conversionValue',
  'revenue',
  'attributedRevenue',
  'spend',
  'cpc',
  'cpa',
  'roas',
  'aov',
  'conversionRate',
] as const;
type Metric = (typeof metricNames)[number];
export type Metrics = Record<Metric, number | null>;
function numberOrNull(value: unknown) {
  return value == null ? null : Number(value);
}
function ratio(n: number | null, d: number | null) {
  return n === null || !d ? null : n / d;
}
export function calculate(row: Record<string, unknown> = {}, spendAvailable = true): Metrics {
  const clicks = Number(row.clicks ?? 0),
    conversions = Number(row.conversions ?? 0);
  const purchases = Number(row.purchases ?? 0),
    attributedPurchases = Number(row.attributed_purchases ?? 0);
  const attributedConversions = Number(row.attributed_conversions ?? 0);
  const spend = spendAvailable ? numberOrNull(row.spend) : null;
  const revenue = numberOrNull(row.revenue),
    attributedRevenue = numberOrNull(row.attributed_revenue);
  const conversionRate = ratio(attributedConversions, clicks);
  return {
    clicks,
    paidTaggedClicks: Number(row.paid_tagged_clicks ?? 0),
    uniqueVisitors: clicks === 0 ? 0 : numberOrNull(row.unique_visitors),
    conversions,
    attributedConversions,
    purchases,
    attributedPurchases,
    conversionValue: numberOrNull(row.conversion_value),
    revenue,
    attributedRevenue,
    spend,
    cpc: ratio(spend, clicks),
    cpa: ratio(spend, attributedPurchases),
    roas: ratio(attributedRevenue, spend),
    aov: ratio(revenue, purchases),
    conversionRate: conversionRate === null ? null : 100 * conversionRate,
  };
}
export function change(current: Metrics, previous: Metrics) {
  return Object.fromEntries(
    metricNames.map((key) => {
      const a = current[key],
        b = previous[key];
      return [key, a === null || !b ? null : (100 * (a - b)) / b];
    }),
  );
}
