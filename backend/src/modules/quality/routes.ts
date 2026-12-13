import { Router } from 'express';
import { z } from 'zod';
import { one, rows } from '../business/store';
import { linkId } from '../business/schema';
import { dates } from '../analytics/report';

const classes = z.enum(['normal', 'suspicious', 'likely_automated', 'unknown', 'unassessed']);
const query = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    campaign: z.uuid().optional(),
    link: linkId.optional(),
    source: z.string().max(4096).optional(),
    classification: classes.optional(),
    offset: z.coerce.number().int().min(0).max(1000000).default(0),
  })
  .strict();
export const qualityRoutes = Router();
export async function trafficQualityReport(workspace:string,input:unknown) {
  const q = query.parse(input);
  dates.parse(q);

  if (q.campaign)
    await one('SELECT id FROM campaigns WHERE workspace_id=$1 AND id=$2', [workspace, q.campaign]);
  if (q.link)
    await one(
      'SELECT id FROM campaign_links WHERE workspace_id=$1 AND id=$2 AND ($3::uuid IS NULL OR campaign_id=$3)',
      [workspace, q.link, q.campaign],
    );
  const args = [workspace, q.from, q.to, q.campaign, q.link, q.source, q.classification];
  const scoped = `WITH traffic AS (
 SELECT c.id,c.assessment_id,c.campaign_id,p.name,c.link_id,c.short_code,c.utm_source,c.device_type,c.country,
 (c.clicked_at AT TIME ZONE w.timezone)::date AS day,coalesce(a.classification,'unassessed') AS label,a.risk_score
 FROM click_events c JOIN workspaces w ON w.id=c.workspace_id JOIN campaigns p ON p.workspace_id=w.id AND p.id=c.campaign_id
 LEFT JOIN traffic_assessments a ON a.id=c.assessment_id
 WHERE w.id=$1 AND c.clicked_at >= ($2::date::timestamp AT TIME ZONE w.timezone)
 AND c.clicked_at < (($3::date+1)::timestamp AT TIME ZONE w.timezone)
 AND ($4::uuid IS NULL OR c.campaign_id=$4) AND ($5::bigint IS NULL OR c.link_id=$5)
 AND ($6::text IS NULL OR c.utm_source=$6) AND ($7::text IS NULL OR coalesce(a.classification,'unassessed')=$7)
 )`;
  const [groups, details] = await Promise.all([
    rows(
      scoped +
        ` SELECT dimension,key,title,count(*)::int AS clicks,
 count(assessment_id)::int AS assessed,count(*) FILTER(WHERE label IN ('suspicious','likely_automated'))::int AS flagged
 FROM traffic CROSS JOIN LATERAL (VALUES
 ('classification',label,label),('day',day::text,day::text),('campaign',campaign_id::text,name),
 ('link',link_id::text,short_code),('source',utm_source,utm_source),('device',device_type,device_type),('country',country,country),
 ('risk',CASE WHEN risk_score IS NULL THEN 'Unscored' WHEN risk_score<25 THEN '0-24' WHEN risk_score<50 THEN '25-49' WHEN risk_score<75 THEN '50-74' ELSE '75-100' END,NULL)
 ) d(dimension,key,title) GROUP BY dimension,key,title ORDER BY dimension,flagged DESC,clicks DESC,key`,
      args,
    ),
    rows(
      scoped +
        ` SELECT a.id::text,p.name AS campaign,a.window_start,a.assessed_at,a.classification,a.risk_score,a.signals,a.features,a.model,a.policy,s.clicks
 FROM (SELECT assessment_id,count(*)::int AS clicks FROM traffic WHERE assessment_id IS NOT NULL GROUP BY assessment_id) s
 JOIN traffic_assessments a ON a.id=s.assessment_id JOIN campaigns p ON p.id=a.campaign_id
 ORDER BY a.risk_score DESC NULLS LAST,a.window_start DESC,a.id LIMIT 31 OFFSET $8`,
      [...args, q.offset],
    ),
  ]);
  const counts = groups.filter((r) => r.dimension === 'classification');
  const totals = counts.reduce(
    (s, r) => ({
      clicks: s.clicks + r.clicks,
      assessed: s.assessed + r.assessed,
      flagged: s.flagged + r.flagged,
    }),
    { clicks: 0, assessed: 0, flagged: 0 },
  );
  return {
    totals,
    groups,
    assessments: details.slice(0, 30),
    nextOffset: details.length > 30 ? q.offset + 30 : null,
  };
}
qualityRoutes.get('/',async(req,res)=>{res.json(await trafficQualityReport(res.locals.w,req.query));});
