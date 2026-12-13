# Service boundaries

server.ts starts Express and requests topic creation on a best-effort basis. Controllers translate HTTP requests, services coordinate storage and repositories own SQL. Redis accelerates reads and coordinates requests across API instances. The consumer runs independently with npm run consumer. If it falls behind, stats lag while valid links still redirect.

```mermaid
flowchart LR
 Browser --> Express
 Express --> Redis
 Express --> PostgreSQL
 Express --> Kafka
 Kafka --> Consumer --> PostgreSQL
```

## Business request boundaries

The management API is another router in the existing Express process. Creating a campaign, editing a destination, ingesting a conversion and importing spend need immediate validation and persistence, so they use synchronous SQL. Click enrichment stays in the independent consumer. The workspace selector is UI state; the server obtains authority from workspace_members on every request.

```mermaid
flowchart LR
  Browser[React management and personal shortener] --> API[Express API]
  Checkout[Authenticated business integration] --> API
  Visitor --> Redirect[Public redirect]
  API --> PG[(PostgreSQL)]
  Redirect --> Cache[(Redis)]
  Redirect --> PG
  Redirect --> Kafka[link.clicked]
  Kafka --> Consumer --> PG
```
