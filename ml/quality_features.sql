-- Nonempty five-minute campaign windows. Keep identifiers inside PostgreSQL.
WITH samples AS (
 SELECT c.id,c.campaign_id,c.clicked_at,c.visitor_key,c.device_type,c.country,c.referrer,c.utm_source,
        date_bin(interval '5 minutes',c.clicked_at,timestamptz '2000-01-01 00:00:00Z') AS bucket,
        nullif(trim(c.user_agent),'') IS NULL AS missing_ua,
        (c.device_type='bot' OR coalesce(c.user_agent,'') ~* '(crawler|spider|headless|curl/|wget/|python-requests)') AS bot_ua,
        EXISTS(SELECT 1 FROM conversion_events v WHERE v.workspace_id=c.workspace_id
         AND v.attributed_click_event_id=c.event_id AND v.occurred_at>=c.clicked_at
         AND v.occurred_at<date_bin(interval '5 minutes',c.clicked_at,timestamptz '2000-01-01 00:00:00Z')+interval '5 minutes') AS converted
 FROM click_events c WHERE c.workspace_id=%(workspace)s AND c.clicked_at>=%(start)s AND c.clicked_at<%(end)s
), counts AS (
 SELECT *,count(*) OVER (PARTITION BY campaign_id,bucket,visitor_key) AS visits,
 extract(epoch FROM clicked_at-lag(clicked_at) OVER(PARTITION BY campaign_id,bucket,visitor_key ORDER BY clicked_at,id))::float8 AS gap,
 count(*) OVER(PARTITION BY campaign_id,bucket,device_type) AS devices,
 count(*) OVER(PARTITION BY campaign_id,bucket,country) AS countries,
 count(*) OVER(PARTITION BY campaign_id,bucket,referrer) AS referrers,
 count(*) OVER(PARTITION BY campaign_id,bucket,utm_source) AS sources,
 count(*) OVER(PARTITION BY campaign_id,bucket,date_trunc('minute',clicked_at)) AS minute_count
 FROM samples
)
SELECT campaign_id,bucket,count(*)::int AS clicks,count(*)/5.0::float8 AS clicks_per_min,
 max(minute_count)::int AS peak_per_min,
 count(visitor_key)::float8/count(*) AS visitor_coverage,
 count(DISTINCT visitor_key)::float8/nullif(count(visitor_key),0) AS unique_ratio,
 max(visits) FILTER(WHERE visitor_key IS NOT NULL)::int AS max_repeats,
 percentile_cont(0.5) WITHIN GROUP(ORDER BY gap) FILTER(WHERE visitor_key IS NOT NULL) AS median_gap,
 max(devices) FILTER(WHERE device_type IS NOT NULL AND device_type<>'unknown')::float8/count(*) AS device_share,
 max(countries) FILTER(WHERE country IS NOT NULL AND country<>'unknown')::float8/count(*) AS country_share,
 max(referrers) FILTER(WHERE referrer IS NOT NULL)::float8/count(*) AS referrer_share,
 max(sources) FILTER(WHERE utm_source IS NOT NULL)::float8/count(*) AS source_share,
 avg(missing_ua::int)::float8 AS missing_ua_share,avg(coalesce(bot_ua,false)::int)::float8 AS bot_ua_share,
 avg(converted::int)::float8 AS converted_share,
 array_agg(id) FILTER(WHERE bucket >= %(score_start)s) AS click_ids
FROM counts GROUP BY campaign_id,bucket ORDER BY campaign_id,bucket
