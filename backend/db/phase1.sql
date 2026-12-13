BEGIN;
ALTER TABLE users ADD COLUMN name text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE revoked_access_tokens (
 token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL
);
CREATE INDEX ON revoked_access_tokens(expires_at);
CREATE TABLE workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, business_name text NOT NULL,
 timezone text NOT NULL, currency char(3) NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE workspace_members (
 workspace_id uuid REFERENCES workspaces, user_id uuid REFERENCES users,
 role text NOT NULL CHECK(role IN ('owner','admin','member','viewer')), joined_at timestamptz DEFAULT now(),
 PRIMARY KEY(workspace_id,user_id)
);
CREATE INDEX ON workspace_members(user_id);
CREATE TABLE campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces,
 name text NOT NULL, description text NOT NULL DEFAULT '', objective text NOT NULL CHECK(objective IN ('traffic','leads','sales','registrations','engagement','custom')),
 channel text NOT NULL CHECK(channel IN ('organic_social','paid_social','search','email','referral','direct','other')),
 budget numeric(15,2) NOT NULL CHECK(budget>=0), currency char(3) NOT NULL,
 start_date date, end_date date, status text NOT NULL CHECK(status IN ('draft','active','paused','completed','archived')),
 created_by uuid NOT NULL REFERENCES users, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 CHECK(end_date>=start_date), UNIQUE(workspace_id,id)
);
CREATE INDEX ON campaigns(workspace_id,status);
ALTER TABLE urls ADD COLUMN workspace_id uuid, ADD COLUMN campaign_id uuid, ADD COLUMN updated_at timestamptz DEFAULT now(),
 ADD COLUMN utm_source text, ADD COLUMN utm_medium text, ADD COLUMN utm_campaign text, ADD COLUMN utm_term text, ADD COLUMN utm_content text,
 ADD FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id) MATCH FULL,
 ADD UNIQUE(workspace_id,campaign_id,id), ADD UNIQUE(workspace_id,campaign_id,id,short_code);
CREATE VIEW campaign_links AS SELECT id,workspace_id,campaign_id,short_code,long_url AS destination_url,utm_source,utm_medium,utm_campaign,utm_term,utm_content,created_at,updated_at,expires_at FROM urls WHERE campaign_id IS NOT NULL;
ALTER TABLE click_events ADD COLUMN workspace_id uuid, ADD COLUMN campaign_id uuid, ADD COLUMN link_id bigint,
 ADD COLUMN visitor_key text, ADD COLUMN browser text, ADD COLUMN operating_system text,
 ADD COLUMN utm_source text, ADD COLUMN utm_medium text, ADD COLUMN utm_campaign text,
 ADD CHECK(num_nonnulls(workspace_id,campaign_id,link_id) IN (0,3)),
 ADD FOREIGN KEY(workspace_id,campaign_id,link_id,short_code) REFERENCES urls(workspace_id,campaign_id,id,short_code),
 ADD UNIQUE(workspace_id,campaign_id,link_id,event_id);
CREATE INDEX ON click_events(workspace_id,visitor_key,clicked_at DESC);
CREATE TABLE conversion_events (
 event_id uuid NOT NULL, workspace_id uuid NOT NULL REFERENCES workspaces, campaign_id uuid NOT NULL, link_id bigint,
 event_type text NOT NULL, external_event_id text, value numeric(15,2) CHECK(value>=0), currency char(3),
 occurred_at timestamptz NOT NULL, attributed_click_event_id text, attribution_model text NOT NULL,
 request_body jsonb NOT NULL, metadata jsonb NOT NULL,
 CHECK((attribution_model='last_click' AND attributed_click_event_id IS NOT NULL AND link_id IS NOT NULL) OR
       (attribution_model='unattributed' AND attributed_click_event_id IS NULL)),
 created_at timestamptz DEFAULT now(), PRIMARY KEY(workspace_id,event_id),
 FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id),
 FOREIGN KEY(workspace_id,campaign_id,link_id) REFERENCES urls(workspace_id,campaign_id,id),
 FOREIGN KEY(workspace_id,campaign_id,link_id,attributed_click_event_id) REFERENCES click_events(workspace_id,campaign_id,link_id,event_id)
);
CREATE INDEX ON conversion_events(workspace_id,campaign_id,occurred_at);
CREATE TABLE campaign_spend (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, campaign_id uuid NOT NULL,
 spend_date date NOT NULL, amount numeric(15,2) NOT NULL CHECK(amount>=0), currency char(3) NOT NULL,
 source text NOT NULL, external_reference text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
 FOREIGN KEY(workspace_id,campaign_id) REFERENCES campaigns(workspace_id,id), UNIQUE(workspace_id,campaign_id,source,external_reference)
);
CREATE INDEX ON campaign_spend(workspace_id,campaign_id,spend_date);
COMMIT;
