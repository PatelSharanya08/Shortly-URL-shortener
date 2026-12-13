import { z } from 'zod';
import { one, rows } from '../business/store';
import { campaign, linkId } from '../business/schema';
import { aggregateFields, calculate, change } from './metrics';

export const dates = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((v) => v.from <= v.to, 'from must precede or equal to');
export const filters = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    interval: z.enum(['hour', 'day', 'week', 'month']).default('day'),
    campaign: z.uuid().optional(),
    channel: campaign.shape.channel.optional(),
    link: linkId.optional(),
    source: z.string().max(4096).optional(),
    medium: z.string().max(4096).optional(),
    device: z.string().max(160).optional(),
    country: z.string().max(160).optional(),
  })
  .strict()
  .refine(
    (v) => v.from <= v.to && daysBetween(v.from, v.to) < 366,
    'Select 1 to 366 calendar days',
  );
function daysBetween(a: string, b: string) {
  return (Date.parse(b) - Date.parse(a)) / 86400000;
}
function shift(day: string, days: number) {
  return new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
}
type Query = z.infer<typeof filters>;
const facets = [
  'campaign',
  'channel',
  'link',
  'source',
  'medium',
  'utmCampaign',
  'referrer',
  'device',
  'country',
] as const;
type Facet = (typeof facets)[number];
const costFacets = new Set(['campaign', 'channel']);

// Each branch can filter on its native timestamp or DATE. The end is exclusive
// and both local midnights are converted independently (including DST changes).
export const inRange = (from: string, end: string) => `(
 (f.event_time >= (${from}::date::timestamp AT TIME ZONE w.timezone)
  AND f.event_time < (${end}::date::timestamp AT TIME ZONE w.timezone))
 OR (f.spend_date >= ${from}::date AND f.spend_date < ${end}::date))`;

async function groups(w: string, q: Query, previous: string) {
  const args: unknown[] = [w, previous, q.from, shift(q.to, 1), q.interval];
  const where = ['f.workspace_id=$1', inRange('$2', '$4')];
  const optional: [unknown, string][] = [
    [q.campaign, 'f.campaign_id'],
    [q.channel, 'c.channel'],
    [q.link, 'f.link_id'],
    [q.source, 'f.utm_source'],
    [q.medium, 'f.utm_medium'],
    [q.device, 'f.device_type'],
    [q.country, 'f.country'],
  ];
  for (const [value, column] of optional)
    if (value !== undefined) {
      args.push(value);
      where.push(column + '=$' + args.length);
    }
  return rows(
    `WITH facts AS (
 SELECT f.*,w.currency AS reporting_currency,c.name,c.channel,u.short_code,
 coalesce(f.spend_date::timestamp,f.event_time AT TIME ZONE w.timezone) AS local_time,
 ($3::date::timestamp AT TIME ZONE w.timezone) AS start_at
 FROM campaign_reporting_facts f JOIN workspaces w ON w.id=f.workspace_id
 JOIN campaigns c ON c.workspace_id=w.id AND c.id=f.campaign_id
 LEFT JOIN urls u ON u.id=f.link_id AND u.workspace_id=w.id WHERE ${where.join(' AND ')}
 ), expanded AS (
 SELECT facts.*,dimension,key,label FROM facts CROSS JOIN LATERAL (VALUES
 ('period',CASE WHEN local_time < $3::date THEN 'previous' ELSE 'current' END,NULL::text),
 ('time',CASE WHEN $5='hour' THEN to_char((start_at+floor(extract(epoch FROM event_time-start_at)/3600)*interval '1 hour') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI"Z"')
 ELSE to_char(date_trunc($5,local_time),'YYYY-MM-DD') END,NULL),
 ('campaign',campaign_id::text,name),('channel',channel,channel),('link',link_id::text,short_code),
 ('source',utm_source,utm_source),('medium',utm_medium,utm_medium),('utmCampaign',utm_campaign,utm_campaign),
 ('referrer',referrer,referrer),('device',device_type,device_type),('country',country,country)
 ) d(dimension,key,label)
 WHERE dimension='period' OR (local_time >= $3::date
 AND (dimension IN ('time','campaign','channel') OR kind<>'spend')
 AND (dimension<>'time' OR $5<>'hour' OR event_time IS NOT NULL)
 AND (dimension<>'link' OR link_id IS NOT NULL)
 AND (dimension NOT IN ('source','medium','utmCampaign','referrer','device','country') OR kind='click' OR attributed))
 )
 SELECT dimension,key,label,${aggregateFields},
 count(*) FILTER(WHERE kind='click' AND traffic_classification IS NOT NULL) AS assessed,
 count(*) FILTER(WHERE kind='click' AND traffic_classification IN ('suspicious','likely_automated')) AS flagged
 FROM expanded GROUP BY dimension,key,label`,
    args,
  );
}
async function grid(w: string, q: Query) {
  if (q.interval === 'hour')
    return rows(
      `SELECT to_char(t AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI"Z"') AS bucket
 FROM workspaces w CROSS JOIN LATERAL generate_series($2::date::timestamp AT TIME ZONE w.timezone,
 (($3::date+1)::timestamp AT TIME ZONE w.timezone)-interval '1 microsecond',interval '1 hour') t WHERE w.id=$1 ORDER BY t`,
      [w, q.from, q.to],
    );
  return rows(
    `SELECT to_char(t,'YYYY-MM-DD') AS bucket FROM generate_series(date_trunc($1,$2::date::timestamp),
 date_trunc($1,$3::date::timestamp),('1 '||$1)::interval) t ORDER BY t`,
    [q.interval, q.from, q.to],
  );
}

export async function campaignReport(workspace: string, input: unknown) {
  const q = filters.parse(input);
  const w = await one('SELECT currency,timezone FROM workspaces WHERE id=$1', [workspace]);
  if (q.campaign)
    await one('SELECT id FROM campaigns WHERE workspace_id=$1 AND id=$2', [workspace, q.campaign]);
  if (q.link)
    await one(
      'SELECT id FROM campaign_links WHERE workspace_id=$1 AND id=$2 AND ($3::uuid IS NULL OR campaign_id=$3)',
      [workspace, q.link, q.campaign],
    );
  const previousFrom = shift(q.from, -daysBetween(q.from, q.to) - 1);
  const [result, buckets] = await Promise.all([
    groups(workspace, q, previousFrom),
    grid(workspace, q),
  ]);
  const allowSpend = [q.link, q.source, q.medium, q.device, q.country].every(
    (v) => v === undefined,
  );
  const periods = result.filter((r) => r.dimension === 'period');
  const current = calculate(
    periods.find((r) => r.key === 'current'),
    allowSpend,
  );
  const previous = calculate(
    periods.find((r) => r.key === 'previous'),
    allowSpend,
  );
  const times = new Map(result.filter((r) => r.dimension === 'time').map((r) => [r.key, r]));
  const series = buckets.map(({ bucket }) => ({
    bucket,
    ...calculate(times.get(bucket), allowSpend && q.interval !== 'hour'),
  }));
  const breakdowns = Object.fromEntries(
    facets.map((facet) => [
      facet,
      result
        .filter((r) => r.dimension === facet)
        .map((r) => ({
          id: r.key,
          label: r.label ?? 'Unspecified',
          ...calculate(r, allowSpend && costFacets.has(facet)),
        }))
        .sort(
          (a, b) => (b.clicks ?? 0) - (a.clicks ?? 0) || String(a.id).localeCompare(String(b.id)),
        ),
    ]),
  ) as Record<Facet, ({ id: string | null; label: string } & ReturnType<typeof calculate>)[]>;
  return {
    trafficQuality: Object.fromEntries(['current','previous'].map(period=>{
      const row=periods.find(r=>r.key===period);
      return [period,{assessedClicks:Number(row?.assessed??0),flaggedClicks:Number(row?.flagged??0)}];
    })),
    timezone: w.timezone,
    currency: w.currency,
    period: { from: q.from, to: q.to },
    previousPeriod: { from: previousFrom, to: shift(q.from, -1) },
    current,
    previous,
    changePercent: change(current, previous),
    series,
    breakdowns,
  };
}
