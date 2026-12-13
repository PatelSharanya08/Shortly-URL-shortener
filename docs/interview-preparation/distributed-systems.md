# Distributed systems questions

**What if Kafka delivers twice?** Both inserts carry the same event ID. PostgreSQL serializes competing unique-index inserts and the duplicate does nothing.

**How do replicas allocate IDs?** Each process needs its own worker number. The per-millisecond sequence distinguishes allocations on one worker.

**Why compare lock tokens?** An expired lease can be acquired by a second caller before the first finishes. Only the current value may transition to completed or be deleted.

## Marketing events

**What if checkout precedes consumption?** The conversion persists as unattributed. Repeating its event ID returns the same stored result. Late reconciliation would require another workflow.

**What if a visitor clicks several links?** The submitted click anchors the identification. The lookup credits the latest eligible observed click in the specified campaign and optional link before conversion, within seven days by default. It cannot reconstruct a cross-device journey.

**How would replicas scale?** Distinct workers generate IDs locally. The same database, signing key and revocation records authorize all replicas. Consumer group members can divide partitions; indexed queries keep tenant lookups bounded by their predicates.
