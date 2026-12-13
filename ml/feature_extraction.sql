-- Feature extraction query: one row per IP address that clicked in the lookback window,
-- with the four features named in the spec (clicks/minute, request frequency,
-- inter-arrival time, unique URLs). Used by ml/feature_extraction.py.
--
-- Design note: features are computed per IP over the WHOLE lookback window (not
-- re-bucketed into sub-windows) -- simpler, and sufficient to catch the "one source,
-- many rapid requests" bot signature named in the spec. Sub-windowing (e.g. score every
-- rolling 5 minutes separately) is a natural next step if you want to catch a bot that
-- goes quiet between bursts, but isn't needed for a first working version.

WITH ip_clicks AS (
  SELECT
    ip_address,
    clicked_at,
    short_code,
    -- gap to this IP's previous click, in seconds; NULL for each IP's first click
    EXTRACT(EPOCH FROM (clicked_at - LAG(clicked_at) OVER (
      PARTITION BY ip_address ORDER BY clicked_at
    ))) AS interarrival_sec
  FROM click_events
  WHERE ip_address IS NOT NULL
    AND clicked_at >= now() - INTERVAL '%(lookback_minutes)s minutes'
)
SELECT
  ip_address,
  count(*)                                              AS total_clicks,
  count(*) / GREATEST(
    EXTRACT(EPOCH FROM (max(clicked_at) - min(clicked_at))) / 60.0, 1.0/60
  )                                                      AS clicks_per_min,
  count(*) / GREATEST(
    EXTRACT(EPOCH FROM (max(clicked_at) - min(clicked_at))), 1.0
  )                                                      AS request_freq,       -- clicks/sec
  avg(interarrival_sec)                                 AS avg_interarrival_sec,
  count(DISTINCT short_code)                            AS unique_urls,
  min(clicked_at)                                       AS window_start,
  max(clicked_at)                                       AS window_end
FROM ip_clicks
GROUP BY ip_address
HAVING count(*) >= 2;  -- inter-arrival time is meaningless for a single click