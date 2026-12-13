# HTTP contract

POST /api/v1/shorten accepts bearer authentication, longUrl and optional ISO expiresAt. An optional UUID Idempotency-Key identifies one creation attempt. First creation returns 201 with shortCode, shortUrl, longUrl, createdAt and nullable expiresAt. Redis replay returns 200. Validation, lock contention and throttling return 400, 409 and 429 respectively.

GET /:shortCode returns 302 and X-Cache on success, or 404 for an expired or unknown code. GET /api/v1/urls/:shortCode/stats requires the owner and returns totalClicks and createdAt with the code. An inaccessible link returns 404. GET /health reports process liveness. A broker or database outage can coexist with a healthy HTTP process.

## Phase 1 REST reference

All examples use JSON unless the content type is text/csv. Supply Authorization: Bearer TOKEN on protected calls. W denotes /api/v1/workspaces/{workspaceId}; C denotes W/campaigns/{campaignId}. IDs shown as W, C, E and CLICK below represent actual UUIDs. Link IDs are decimal strings. Lists return arrays and single-resource writes return objects. Monetary SQL values may be decimal strings in responses.

| Method and path | Input example | Success example (selected fields) |
|---|---|---|
| POST /api/v1/auth/register | {"name":"Maya","email":"maya@example.com","password":"example-only-password"} | 201 {"user":{"id":"U","name":"Maya"},"token":"?"} |
| POST /api/v1/auth/login | {"email":"maya@example.com","password":"example-only-password"} | 200 {"user":{"id":"U"},"token":"?"} |
| POST /api/v1/auth/logout | Empty body | 204, token revoked |
| GET /api/v1/auth/me | Bearer token | 200 {"id":"U","name":"Maya","email":"maya@example.com","created_at":"?"} |
| POST /api/v1/workspaces | {"name":"Studio","business_name":"Studio Ltd","timezone":"Asia/Kolkata","currency":"INR"} | 201 {"id":"W","name":"Studio"} |
| GET /api/v1/workspaces | Bearer token | 200 [{"id":"W","role":"owner"}] |
| GET W | Membership required | 200 {"id":"W","timezone":"Asia/Kolkata"} |
| PATCH W | {"business_name":"Studio India"} | 200 {"business_name":"Studio India"} |
| GET W/members | Membership required | 200 [{"user_id":"U","role":"owner"}] |
| POST W/members | {"email":"reader@example.com","role":"viewer"} | 201 {"workspace_id":"W","role":"viewer"} |
| POST W/campaigns | {"name":"Winter Sale","channel":"email","objective":"sales","budget":1200,"currency":"INR"} | 201 {"id":"C","status":"draft","workspace_id":"W"} |
| GET W/campaigns?status=active&search=Winter | Optional filters | 200 [{"id":"C","name":"Winter Sale"}] |
| GET C | Membership required | 200 {"id":"C","created_by":"U","budget":"1200.00"} |
| PATCH C | {"status":"paused","end_date":"2026-12-31"} | 200 {"id":"C","status":"paused"} |
| DELETE C | Empty body | 200 {"id":"C","status":"archived"} |
| POST C/links | {"longUrl":"https://example.com/sale?lang=en","utm_source":"newsletter","utm_medium":"email","expiresAt":"2027-01-01T00:00:00Z"} | 201 {"id":"123","short_code":"Ab12","trackingUrl":"https://example.com/sale?lang=en&utm_source=newsletter&utm_medium=email","shortUrl":"https://short.example/Ab12"} |
| GET C/links | Membership required | 200 [{"id":"123","campaign_id":"C","utm_source":"newsletter"}] |
| GET W/links/123 | Membership required | 200 {"id":"123","destination_url":"https://example.com/sale?lang=en"} |
| PATCH W/links/123 | {"longUrl":"https://example.com/winter","utm_content":"hero"} | 200 {"id":"123","utm_content":"hero"} |
| POST W/events/conversions | Conversion contract below | 201 {"event_id":"E","attribution_model":"last_click","attributed_click_event_id":"CLICK"} |
| POST /api/v1/events/conversions | Same contract plus X-Workspace-Id header | Same response and authorization |
| GET W/events/conversions?campaign_id=C | Optional campaign filter | 200 [{"event_id":"E","event_type":"purchase","value":"250.00","currency":"INR","attribution_model":"last_click"}] |
| POST C/spend | {"spend_date":"2026-12-01","amount":1200,"currency":"INR","source":"manual"} | 201 {"id":"S","amount":"1200.00"} |
| GET C/spend?from=2026-12-01&to=2026-12-31 | Inclusive date bounds | 200 [{"id":"S","currency":"INR","source":"manual"}] |
| PATCH W/spend/{spendId} | {"amount":1100} | 200 {"id":"S","amount":"1100.00"} |
| DELETE W/spend/{spendId} | Empty body | 204 |
| POST W/spend/import | Raw UTF-8 file contents, Content-Type: text/csv, up to 1 MB | 200 {"imported":2,"duplicates":1,"errors":[{"row":5,"message":"Unknown or ambiguous campaign"}]} |

### Conversion ingestion

The merchant server retains shortly_click_id from the landing page and submits it as click_id. Use a stable event_id on network retries. Membership supplies write permission; the workspace header only selects a scope. Send a campaign_id or link_id. Both must agree when supplied.

```json
{"event_id":"d91c72ac-07d1-40f1-9582-a478661af05b","campaign_id":"bfd5aa23-2d9a-4183-a753-251dcee27dd8","event_type":"purchase","external_event_id":"order-781","value":250,"currency":"INR","occurred_at":"2026-12-13T11:30:00Z","click_id":"889369ad-042d-4f44-a73e-c93ab6375255","metadata":{"product":"winter-box"}}
```

event_id is the deduplication key within the workspace. An identical validated request replays with 200; changed input with that ID returns 409. external_event_id is a merchant reference. If click evidence is missing, the event still returns 201 with attribution_model set to unattributed. The API accepts currency as a three-letter uppercase code and amounts with up to two decimal places. It does not perform exchange-rate conversion.

### CSV upload

```csv
date,campaign_name,amount,currency,source,external_reference
2026-12-01,Winter Sale,1200,INR,instagram,ref-001
2026-12-02,Winter Sale,1500,INR,instagram,ref-002
```

An absent source defaults to csv_import. Column names are case sensitive; campaign names match exactly after trimming CSV field whitespace. Duplicate source/reference pairs skip an insert within the same campaign. Validation errors in JSON requests return 400, missing credentials return 401, insufficient role returns 403 and resources outside the caller's workspace return 404.

## Workspace performance reporting

All three endpoints require bearer authentication and workspace membership. Viewer access is sufficient. W denotes /api/v1/workspaces/{workspaceId}. A campaign or link outside that scope returns 404.

| GET endpoint | Response |
|---|---|
| W/analytics/report | Live JSON with timezone, currency, period, previousPeriod, current, previous, changePercent, series and breakdowns. |
| W/analytics/report.csv | Same filters and metric engine. Downloads one row per time bucket, with empty cells for unavailable numbers. |
| W/analytics/daily | Stored campaign-day snapshots. Required query parameters are campaign, from and to. Empty array if no matching rows have been rebuilt. |

Live report example: `GET /api/v1/workspaces/{workspaceId}/analytics/report?from=2026-12-01&to=2026-12-07&interval=day&source=newsletter`. The comparison covers November 24 through 30. from and to are inclusive ISO dates. Optional interval accepts hour, day (default), week and month. Optional campaign (UUID), link (decimal ID string), channel, source, medium, device and country apply exact matches. A link and campaign supplied together must agree. Click-level filters make spend and cost ratios unavailable. Invalid filter names or date ranges return 400. The JSON series carries bucket, counts, sums and ratios; the CSV exports those same fields plus currency. Breakdowns include campaign, link, channel, source, medium, utmCampaign, referrer, device and country. [Metric definitions](../phases/phase-2-campaign-analytics.md).

## Traffic quality

GET /api/v1/workspaces/{workspaceId}/traffic-quality requires bearer authentication and membership (viewer is sufficient). Supply inclusive from and to dates. Optional filters are campaign (UUID), link (decimal ID), source (UTM source), classification and offset. Classification accepts normal, suspicious, likely_automated, unknown and unassessed. The API returns totals (clicks, assessed, flagged), grouped click counts and up to 30 assessments with nextOffset. Flagged combines suspicious and likely_automated. Groups cover classification, risk band, local day, campaign, link, source, device and country. The highest risk scores appear first in the evidence page. Each record includes the timestamp, campaign window start, full features, matching clicks, signals, model and policy. A workspace without observations returns zero counts and empty arrays. An existing click without a worker result remains unassessed.

GET /api/v1/workspaces/{workspaceId}/analytics/report also returns trafficQuality.current and trafficQuality.previous, each containing assessedClicks and flaggedClicks under the same report filters. These are additional coverage counts. CSV exports and daily snapshots keep their Phase 2 activity contract.

## Workspace intelligence

Under /api/v1/workspaces/{workspaceId}/intelligence, authentication and membership are required.

| Method and path | Request | Response |
|---|---|---|
| POST /investigations | {"question":"Why did ROAS decline?","from":"2026-12-01","to":"2026-12-07"} plus optional campaign UUID | 201 with persisted run, status, trace, evidence-linked findings and recommendations. Inspect status for worker or evidence failures. |
| GET /investigations?offset=0 | Optional nonnegative offset | Up to 30 summaries, most recent first. |
| GET /investigations/{id} | Workspace-scoped ID | Full run and current recommendation decisions. |
| PATCH /recommendations/{id} | {"decision":"approved"}, rejected or dismissed | Decision and timestamp; 409 for a conflicting final decision. |

Dates follow Phase 2 report validation. Viewers can read. Starting a run requires write access; recording a decision requires owner or admin. An inaccessible investigation or recommendation returns 404. [Graph and tool schemas](../phases/phase-4-campaign-intelligence.md).
