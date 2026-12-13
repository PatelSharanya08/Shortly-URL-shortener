# Backend questions

**What happens when Redis fails?** Cache reads fall back to SQL and the limiter allows traffic. Keyed writes rely on the PostgreSQL unique index and stored request fields.

**How does throttling work?** tokenBucket.ts refills elapsed-time tokens up to capacity and spends one per allowed request in a single Lua call. Example settings allow bursts of five creations or thirty redirects per IP, refilling one or ten tokens per second respectively. This limits admissions over time; slow admitted requests may still accumulate concurrently.

**Can an expiring link survive a cache hit?** The cache stores absolute expiry and caps the TTL at remaining lifetime.

## Accounts and tenants

**How is a protected route checked?** authenticate verifies the signed bearer token and checks its digest against the logout table. The workspace router then loads membership and scopes the requested resource by workspace.

**What if the client changes the path ID?** Missing membership returns 404. A viewer in an authorized workspace receives 403 on writes. Verified identity alone does not confer campaign ownership.

**Where does logic live?** Auth uses route/controller/service/repository. Small workspace CRUD handlers use shared SQL helpers. conversions.ts owns attribution and replay rules, spend.ts owns parsing and imports, and UrlService owns redirect resolution.
