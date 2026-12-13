# Phase 1 - Campaign management

## Run and upgrade

Use backend/docker-compose.yml for PostgreSQL, Redis and Kafka. Fresh PostgreSQL volumes load schema.sql followed by phase1.sql. For an existing Phase 0 volume, apply phase1.sql **once**, during an API/consumer deployment pause. The migration runs in one transaction. From backend in PowerShell with the Compose PostgreSQL service running:

```powershell
Get-Content -Raw db/phase1.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U postgres -d url_shortener
```

Configure backend/.env from .env.example, including a private JWT_SECRET, JWT_EXPIRES_IN (for example 1h), and a distinct WORKER_ID per API replica. ATTRIBUTION_WINDOW_DAYS defaults to 7. Run npm run dev and npm run consumer in separate backend terminals. Run npm run dev in frontend. Start the updated consumer before restarting API traffic. Existing accounts retain their credentials and default to an empty display name. Existing standalone codes retain their destinations and expiry.

## Walk through one sale

1. Register, create a workspace and create a sales campaign. Settings lets the owner assign an existing account a role.
2. Add a link with the email channel's UTM fields. The tracking preview shows the decorated destination. Distribute the **short URL** to collect clicks. Opening the full destination directly bypasses Shortly.
3. Follow the short link. Capture shortly_click_id from the landing URL and preserve it through checkout in your own website integration. The application supplies the parameter; the merchant controls its checkout.
4. After consumer ingestion, send the conversion from a trusted backend with a workspace writer's bearer token and a stable event_id. A confirmed click association appears as last_click. Without evidence the row remains unattributed.
5. Add manual spend or import a CSV. Campaign detail shows the actual spend, conversions and links. Archiving preserves all three histories and public links continue resolving.

## Implementation map

| Feature | Main files |
|---|---|
| Account lifecycle | routes/auth.routes.ts, services/auth.service.ts, repositories/user.repository.ts, middleware/authenticate.ts |
| Membership, campaigns, roles and links | modules/business/routes.ts, schema.ts and store.ts |
| Redirect & tracking | services/url.service.ts, modules/business/tracking.ts, repositories/url.cache.ts |
| Event enrichment | config/kafka.ts, consumer.ts, repositories/clickEvent.repository.ts |
| Evidence and time window | modules/business/conversions.ts |
| Spend and CSV | modules/business/spend.ts |
| Workspace interface | frontend/src/pages/Management.tsx, components/BusinessForm.tsx and api/business.ts |
| Schema and deployment | backend/db/phase1.sql and docker-compose.yml |

Backend paths in the table begin at backend/src unless otherwise indicated.

## Prototype limits and next phase

Conversion ingestion uses an authenticated business account. Dedicated integration credentials, refresh tokens, reconciliation of late clicks, key rotation, cursor pagination, background imports and provider integrations are deferred. Lists are intended for small workspaces. Spend and conversion values retain their original currency; aggregate only compatible currencies. Before Phase 2, define reporting timezone boundaries, attribution completeness, currency policy and which conversion types count as revenue. No revenue or ROAS estimate is implied by a click.
