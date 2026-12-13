BEGIN;

-- One fact per input row. The optional click join is unique on event_id and
-- can point to an earlier period than the conversion itself.
CREATE VIEW campaign_reporting_facts AS
SELECT workspace_id,campaign_id,link_id,clicked_at AS event_time,NULL::date AS spend_date,
       'click'::text AS kind,visitor_key,utm_source,utm_medium,utm_campaign,device_type,country,referrer,
       NULL::text AS event_type,false AS attributed,NULL::numeric AS amount,NULL::text AS currency
FROM click_events WHERE workspace_id IS NOT NULL
UNION ALL
SELECT v.workspace_id,v.campaign_id,v.link_id,v.occurred_at,NULL,'conversion',NULL,
       c.utm_source,c.utm_medium,c.utm_campaign,c.device_type,c.country,c.referrer,
       v.event_type,v.attributed_click_event_id IS NOT NULL,v.value,v.currency
FROM conversion_events v LEFT JOIN click_events c ON c.workspace_id=v.workspace_id AND c.event_id=v.attributed_click_event_id
UNION ALL
SELECT workspace_id,campaign_id,NULL,NULL,spend_date,'spend',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,false,amount,currency
FROM campaign_spend;

CREATE INDEX click_events_workspace_time ON click_events(workspace_id,clicked_at) WHERE workspace_id IS NOT NULL;
CREATE INDEX conversion_events_workspace_time ON conversion_events(workspace_id,occurred_at);
CREATE INDEX campaign_spend_workspace_date ON campaign_spend(workspace_id,spend_date);

CREATE TABLE campaign_daily_metrics (
 workspace_id uuid NOT NULL, campaign_id uuid NOT NULL, metric_date date NOT NULL,
 timezone text NOT NULL,currency text NOT NULL,clicks bigint NOT NULL,paid_tagged_clicks bigint NOT NULL,unique_visitors bigint,
 conversions bigint NOT NULL,attributed_conversions bigint NOT NULL,purchases bigint NOT NULL,
 attributed_purchases bigint NOT NULL,conversion_value numeric,revenue numeric,attributed_revenue numeric,spend numeric,
 refreshed_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,metric_date,campaign_id),
 FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id)
);
COMMIT;
