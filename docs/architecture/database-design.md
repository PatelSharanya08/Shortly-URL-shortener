# PostgreSQL storage

users.id identifies the owner of urls.user_id. urls.id holds a Snowflake BIGINT; urls.short_code is independently unique for redirect lookup. The database sequence remains as a default for other inserts. The partial unique index on idempotency_key covers keyed writes. click_events stores click time and request context; indexes on code/time and IP/time support existing analytics.

Apply backend/db/schema.sql to the existing Phase 0 database before starting the updated consumer. Compose initialization scripts only run automatically for fresh volumes. The additive event_id TEXT column and unique index allow existing rows with NULL IDs. New messages use UUID strings; legacy deliveries use a stable topic/partition/offset identity. Old rows cannot reliably be matched to replayed historical messages. Deploy the updated consumer before the producer and drain old API instances during the cache namespace transition.

## Business relationships

backend/db/phase1.sql extends urls in place. campaign_links is a view over campaign rows in urls; id is the Snowflake BIGINT (serialized as a string by pg), and destination_url aliases long_url. Standalone rows have both ownership-context columns null. MATCH FULL requires workspace and campaign to be present together. Composite references prevent attaching a link, click, spend or attributed conversion to a campaign from another workspace. The conversion has a campaign even when attribution is unavailable; attributed_click_event_id establishes the separate observed relationship.

(workspace_id,user_id) identifies a membership. UUIDs identify workspaces, campaigns and conversion events. NUMERIC(15,2) stores monetary amounts. The spend reference is unique per workspace, campaign and source when supplied. The visitor/time index supports the eligibility query; the campaign/date indexes support spend and conversion listing. Conversion metadata is JSONB for merchant-specific fields. request_body stores the validated ingestion data for idempotency comparison. Existing URL records and click history remain in place.

```mermaid
erDiagram
 USERS ||--o{ WORKSPACE_MEMBERS : joins
 WORKSPACES ||--o{ WORKSPACE_MEMBERS : authorizes
 WORKSPACES ||--o{ CAMPAIGNS : owns
 USERS ||--o{ URLS : creates
 CAMPAIGNS o|--o{ URLS : groups
 URLS o|--o{ CLICK_EVENTS : tracks
 CAMPAIGNS ||--o{ CONVERSION_EVENTS : receives
 CLICK_EVENTS o|--o{ CONVERSION_EVENTS : attributes
 CAMPAIGNS ||--o{ CAMPAIGN_SPEND : costs
```

## Analytical read model

phase2.sql creates the campaign_reporting_facts UNION ALL view and campaign_daily_metrics snapshot table. Its primary key (workspace_id,metric_date,campaign_id) enforces the rebuild grain. A composite foreign key enforces campaign ownership. Daily rows store count and amount inputs plus currency and timezone. Ratios are calculated at read time. Tenant/time indexes coexist with existing campaign-specific indexes. [Rebuild and indexing decisions](../phases/phase-2-campaign-analytics.md).

## Campaign window assessments

traffic_assessments stores one current result per workspace, campaign and five-minute UTC window. Each scored click references its window via assessment_id. The composite foreign key checks tenant and campaign. A left join in campaign_reporting_facts preserves clicks that have not been assessed yet. The worker uses the existing tenant/time click index, an attributed-conversion lookup index and a unique assessment upsert key. [Feature definitions and retry semantics](../phases/phase-3-traffic-quality.md).
