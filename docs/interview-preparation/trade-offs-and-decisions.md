# Interview trade-offs

**Why Kafka over a direct insert?** Redirects need no analytics database acknowledgement and consumption can pause. A process crash before publication can lose data.

**Why PostgreSQL over MongoDB?** Ownership, unique keys and grouped click queries map directly to constraints and joins.

**Which guarantee is weaker than it looks?** Consumer deduplication protects persisted counts on replay; it cannot recover clicks that never reached Kafka.

## Phase 1 choices

Shared tables simplify deployment but require tenant-aware SQL. The campaign_links view preserves one redirect identity. CSV avoids provider credentials at the cost of manual matching and partial success. Last-click attribution records one explainable touch while omitting earlier contributions. ADR-005 through ADR-009 detail alternatives.
