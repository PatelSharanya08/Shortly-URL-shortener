BEGIN;
CREATE TABLE traffic_assessments (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL, campaign_id uuid NOT NULL, window_start timestamptz NOT NULL,
 risk_score integer CHECK (risk_score BETWEEN 0 AND 100),
 classification text NOT NULL CHECK(classification IN ('normal','suspicious','likely_automated','unknown')),
 signals jsonb NOT NULL, features jsonb NOT NULL, model jsonb NOT NULL, policy jsonb NOT NULL,
 assessed_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,campaign_id,window_start), UNIQUE(workspace_id,campaign_id,id),
 FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id),
 CHECK ((classification='unknown')=(risk_score IS NULL))
);
ALTER TABLE click_events ADD COLUMN assessment_id bigint,
 ADD CHECK(assessment_id IS NULL OR (workspace_id IS NOT NULL AND campaign_id IS NOT NULL)),
 ADD FOREIGN KEY(workspace_id,campaign_id,assessment_id) REFERENCES traffic_assessments(workspace_id,campaign_id,id);
CREATE INDEX traffic_assessments_workspace_time ON traffic_assessments(workspace_id,window_start);
CREATE INDEX click_events_assessment ON click_events(assessment_id) WHERE assessment_id IS NOT NULL;
CREATE INDEX conversion_events_attributed_click ON conversion_events(workspace_id,attributed_click_event_id)
 WHERE attributed_click_event_id IS NOT NULL;
CREATE OR REPLACE VIEW campaign_reporting_facts AS
SELECT ce.workspace_id,ce.campaign_id,ce.link_id,ce.clicked_at AS event_time,NULL::date AS spend_date,
       'click'::text AS kind,visitor_key,utm_source,utm_medium,utm_campaign,device_type,country,referrer,
       NULL::text AS event_type,false AS attributed,NULL::numeric AS amount,NULL::text AS currency, a.classification AS traffic_classification
FROM click_events ce LEFT JOIN traffic_assessments a ON a.id=ce.assessment_id
WHERE ce.workspace_id IS NOT NULL
UNION ALL
SELECT v.workspace_id,v.campaign_id,v.link_id,v.occurred_at,NULL,'conversion',NULL,
       c.utm_source,c.utm_medium,c.utm_campaign,c.device_type,c.country,c.referrer,
       v.event_type,v.attributed_click_event_id IS NOT NULL,v.value,v.currency,NULL
FROM conversion_events v LEFT JOIN click_events c ON c.workspace_id=v.workspace_id AND c.event_id=v.attributed_click_event_id
UNION ALL
SELECT workspace_id,campaign_id,NULL,NULL,spend_date,'spend',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,false,amount,currency,NULL
FROM campaign_spend;
COMMIT;
