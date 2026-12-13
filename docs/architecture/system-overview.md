# System overview

## Baseline inspection

React and Vite provide an authenticated shortening form, locally remembered recent links, per-ticket stats, a dashboard and a public health probe. Express server.ts starts the API. app.ts mounts health and feature routers before the root short-code lookup. URL routes connect authentication, rate limiting and Zod to controllers. UrlService coordinates the Snowflake generator, Base62 encoder, Redis cache and PostgreSQL repositories. PostgreSQL owns users, destinations, expiry and click history. Compose supplies infrastructure.

Originally a cache hit returned a raw destination for up to 24 hours without consulting expiry. The idempotency helper stored a shared sentinel and cached a response without its request identity. Redirects launched a Kafka send independently. A separate consumer enriched clicks with device and country and inserted every delivery. The repository already included analytics, anomaly queries and Python ML code before Phase 0.

## Phase 0 implementation

[Request paths](low-level-design.md) traces creation, cache lookup and redirect after stabilization. [Click delivery](event-driven-architecture.md) covers consumer persistence and replay. The form retains its request key when retrying the same destination after failure. Ticket stats expose errors and the health probe times out after five seconds.

## Phase 1 implementation

The authenticated management UI selects a workspace. Express verifies membership on each business request. PostgreSQL owns campaigns, spend, conversions and link associations. The public redirect loads a Phase 1 cache entry or a urls row, then publishes a version 2 click. Personal shortening remains available separately. The Phase 0 sections above describe the earlier release. See [Phase 1 setup and walkthrough](../phases/phase-1-campaign-management.md).

## Phase 2 reporting

Overview and Campaign analytics now read the workspace-scoped performance API. It combines persisted clicks, conversions and spend in PostgreSQL. The separate daily rebuild job shares the aggregate definitions. The redirect and Kafka consumer remain independent of reporting. [Phase 2 architecture](../phases/phase-2-campaign-analytics.md).

## Phase 3 traffic quality

The management application adds a tenant-scoped traffic-quality report. A separate Python worker scores five-minute campaign windows after Kafka consumption. PostgreSQL retains the current assessment and the exact click rows it covered. Raw click counts continue to include all campaign traffic. See the [worker guide](../phases/phase-3-traffic-quality.md) and [data-flow diagram](../diagrams/traffic-quality-flow.mmd).

## Recommend-only campaign intelligence

Express hosts authorization, analytical tools and persistence. One Python LangGraph subprocess directs the investigation over a fixed read-only protocol. Phase 2 supplies business metrics and Phase 3 supplies traffic evidence. The UI shows observations, hypotheses, evidence limits and a separate recommendation review workflow. [Phase 4 architecture](../phases/phase-4-campaign-intelligence.md).
