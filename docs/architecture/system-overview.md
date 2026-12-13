# System overview

## Baseline inspection

React and Vite provide an authenticated shortening form, locally remembered recent links, per-ticket stats, a dashboard and a public health probe. Express server.ts starts the API. app.ts mounts health and feature routers before the root short-code lookup. URL routes connect authentication, rate limiting and Zod to controllers. UrlService coordinates the Snowflake generator, Base62 encoder, Redis cache and PostgreSQL repositories. PostgreSQL owns users, destinations, expiry and click history. Compose supplies infrastructure.

Originally a cache hit returned a raw destination for up to 24 hours without consulting expiry. The idempotency helper stored a shared sentinel and cached a response without its request identity. Redirects launched a Kafka send independently. A separate consumer enriched clicks with device and country and inserted every delivery. The repository already included analytics, anomaly queries and Python ML code before Phase 0.

## Phase 0 implementation

[Request paths](low-level-design.md) traces creation, cache lookup and redirect after stabilization. [Click delivery](event-driven-architecture.md) covers consumer persistence and replay. The form retains its request key when retrying the same destination after failure. Ticket stats expose errors and the health probe times out after five seconds.

## Phase 1 implementation

The authenticated management UI selects a workspace. Express verifies membership on each business request. PostgreSQL owns campaigns, spend, conversions and link associations. The public redirect loads a Phase 1 cache entry or a urls row, then publishes a version 2 click. Personal shortening remains available separately. The Phase 0 sections above describe the earlier release. See [Phase 1 setup and walkthrough](../phases/phase-1-campaign-management.md).
