# Phase 2 campaign analytics

## Run the dashboard

Fresh Compose volumes apply backend/db/phase2.sql after the Phase 1 schema. For an existing Phase 1 database, apply the additive migration once. From backend in PowerShell:

```powershell
Get-Content -Raw db/phase2.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d url_shortener
```

Start the existing API, consumer and frontend. Open a workspace and select **Overview** or **Campaign analytics**. Overview starts with the last 30 completed dates in the workspace timezone. The campaign page requires one campaign. Apply filters to update the KPIs, comparison dates, trends, breakdowns and CSV. Tables rank the top ten observed groups by the selected metric. All groups are available in the report response. Campaigns without matching facts can still be selected through the campaign filter.

## Data flow

```mermaid
flowchart LR
  Kafka --> Consumer --> Clicks[(click_events)]
  Checkout --> Conversions[(conversion_events)]
  Import[Manual entry or CSV] --> Spend[(campaign_spend)]
  Clicks --> Facts[campaign_reporting_facts]
  Conversions --> Facts
  Spend --> Facts
  Facts --> Report[Workspace report service]
  Report --> UI[Dashboard or CSV]
  Facts --> Job[Range rebuild]
  Job --> Daily[(campaign_daily_metrics)]
  Daily --> Snapshot[Daily snapshot API]
```

A visit enters the report after consumer persistence. A conversion belongs to its occurrence date even when the credited click happened earlier. Joining the unique attributed click supplies observed source, medium, UTM campaign, referrer, device and country. A conversion with a supplied link may count in the link report without click evidence. Traffic-dimension breakdowns require an attributed click for conversions. The workspace or campaign total also includes unattributed conversions. An unspecified dimension represents missing recorded information.

Campaign channel is the current campaign classification; editing it reclassifies historical reports. UTMs, device and referrer come from the stored click. Spend.source identifies the cost entry or provider and does not reliably identify a UTM source. The report never allocates campaign spend across devices, links or sources.

## Metric dictionary

| Output | Meaning |
|---|---|
| clicks | Count of stored workspace click events. Standalone links are excluded. |
| paidTaggedClicks | Clicks whose recorded, lowercased and trimmed UTM medium equals cpc, ppc, paid, paid_social, paid_search or paid_display. Zero means no matches. This does not verify billing. |
| uniqueVisitors | Distinct workspace visitor keys for the full selection. Null if any selected click lacks a key; zero for no clicks. A key approximates a browser/network combination. |
| conversions / attributedConversions | All recorded conversion events / those carrying recorded click credit. Multiple conversions per click are possible. |
| purchases / attributedPurchases | Conversion counts restricted to event_type equal to purchase, case-insensitive. These count orders, not first-time customers. |
| conversionValue | Sum of values across all selected conversion types. A valued lead may contribute here. |
| revenue / attributedRevenue | Sum of purchase values / sum of click-attributed purchase values. Merchant-declared gross values; no refund or tax model. |
| spend | Sum of recorded spend rows. A recorded zero remains zero. A campaign budget is never substituted for actual spend. |
| cpc | Recorded campaign spend divided by **all** clicks (blended CPC). Provider-billed clicks and paid-only spend are unavailable. |
| cpa | Recorded spend divided by attributed purchases. The dashboard uses a purchase as its acquisition action. Customer acquisition cost would require customer identity and first-purchase history. |
| roas | Attributed purchase revenue divided by recorded spend, expressed as a multiple. Interpreting it as advertising return assumes the submitted spend represents advertising cost. |
| aov | Purchase revenue divided by all purchase events in scope. |
| conversionRate | 100 times attributed conversion events divided by clicks in the selected period. This activity ratio can exceed 100% and is not a visitor-cohort conversion probability. |
| changePercent | 100 times (current minus previous) divided by previous. Null for a zero or unavailable baseline. For percentage KPIs this is relative change. |

Monetary sums require at least one relevant observation, every relevant value, and an exact match to workspace currency for every contributing row. A missing value or foreign currency makes that monetary result unavailable; there is no silent partial sum or FX conversion. Each metric checks its own contributing rows. Missing spend entries across a business cannot be detected. Totals describe recorded activity. Ratios require both operands and a nonzero denominator. CTR is omitted because impressions are unavailable.

## Query design

backend/src/modules/analytics/report.ts reads a UNION ALL view over the three event grains. Joining clicks, orders and spend directly on campaign ID would multiply rows. The only enrichment join between fact tables looks up one unique credited click. Parameterized predicates restrict workspace, dates, campaign, channel, link and traffic dimensions before aggregation. A lateral VALUES expression assigns each fact to the applicable report groups. SQL FILTER clauses count or sum only the relevant kinds within a group. metrics.ts defines shared aggregate inputs, ratios and null handling. CSV and React use the same report service. A future internal caller can call campaignReport(authorizedWorkspaceId, filters) after establishing its own tenant authorization.

PostgreSQL timestamptz preserves event instants. A local start date and the day after the end date are converted separately to UTC bounds, so DST does not assume a 24-hour day. Spend is a calendar DATE. Days and months follow the workspace calendar; weeks start Monday. Edge buckets contain only selected dates. Hourly buckets are elapsed 60-minute intervals from local midnight, identified by UTC instant and displayed in the workspace timezone. A repeated local clock hour therefore has distinct labels. Non-hour DST changes may produce a partial final interval. The preceding period has the same number of local calendar dates. Empty time buckets have zero observed event counts and unavailable monetary sums. Spend has no intraday timestamp, so hourly trend spend and cost ratios are null even though the period KPI can use date-level spend.

## Daily rebuild

From backend, after applying the schema:

```sh
npm run analytics:daily -- WORKSPACE_UUID 2026-12-01 2026-12-31
```

The job in src/jobs/campaign-daily.ts calls rebuildDaily. It locks rebuilds for one workspace with a transaction-scoped advisory lock, deletes that workspace's old rows within the inclusive date range, and inserts recomputed groups from the raw facts in the same transaction. A retry produces the same metric values for unchanged input; refreshed_at records each rebuild. A deleted spend entry disappears even if it was the last fact for a campaign day. Only dates with observed facts produce rows. Rebuild affected dates after edits or late ingestion. If workspace timezone or currency changes, rebuild the full affected history. Snapshots retain their reporting timezone and currency.

The live dashboard always reads raw facts. Daily distinct counts cannot be added across dates or campaigns, ratios need fresh denominators, and daily rows have no traffic dimensions. The daily API is an explicit snapshot interface for repeated day-level reads. There is no automatic scheduler or refresh guarantee. PostgreSQL MVCC lets readers see the previous committed snapshot during replacement.

## Operational boundaries

The migration adds tenant/time indexes for clicks and conversions and tenant/date for spend. Existing tenant/campaign indexes support narrower queries and the click-event unique index supports attribution joins. The report requests at most 366 local dates; breakdowns and distinct counts still grow with cardinality. Inspect EXPLAIN (ANALYZE, BUFFERS) against representative workloads before adding more indexes or a reporting store. There is no measured performance claim.

The prototype shares PostgreSQL between transactional writes (OLTP) and analytical reads. This avoids another system to synchronize. Longer scans, distinct aggregation and repeated dimension grouping can compete with ingestion. A reporting replica, rollups for specific grains or an OLAP system would be candidates once workload measurements justify them.
