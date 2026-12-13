# Distributed systems questions

**What if Kafka delivers twice?** Both inserts carry the same event ID. PostgreSQL serializes competing unique-index inserts and the duplicate does nothing.

**How do replicas allocate IDs?** Each process needs its own worker number. The per-millisecond sequence distinguishes allocations on one worker.

**Why compare lock tokens?** An expired lease can be acquired by a second caller before the first finishes. Only the current value may transition to completed or be deleted.

## Marketing events

**What if checkout precedes consumption?** The conversion persists as unattributed. Repeating its event ID returns the same stored result. Late reconciliation would require another workflow.

**What if a visitor clicks several links?** The submitted click anchors the identification. The lookup credits the latest eligible observed click in the specified campaign and optional link before conversion, within seven days by default. It cannot reconstruct a cross-device journey.

**How would replicas scale?** Distinct workers generate IDs locally. The same database, signing key and revocation records authorize all replicas. Consumer group members can divide partitions; indexed queries keep tenant lookups bounded by their predicates.

## Hybrid traffic scoring

**Why use rules and Isolation Forest together?** A repeated visitor rule has explicit evidence even during cold start. A forest can identify unfamiliar combinations relative to earlier workspace activity. Both feed a bounded review score, with separate rule and model evidence.

**Why train on a separate time range?** Fitting on the target burst risks learning the burst as typical. The worker trains on 14 days before the target range, with a minimum sample count. Unlabeled history can still contain automation.

**Why can a legitimate campaign score highly?** A product launch can concentrate many visitors from one source and geography. Network-based keys can merge people. A flagged window is an investigation lead. The dashboard keeps all clicks in campaign totals.

**How would you measure quality?** Independently review samples across both sides of the threshold, reserve a later period for evaluation and report precision and recall at a stated grain. A synthetic demo proves the pipeline executes; it supplies no real-world detection-rate estimate.

**What if the model or worker is down?** Model failures leave a recorded rules-only result. A stopped worker leaves new clicks unassessed; the consumer and redirect proceed independently. A rerun replaces each window and attaches only the click rows it read.

**Why avoid a second Kafka consumer and a model-serving API?** Historical training and repeatable window reads already need persisted events. A PostgreSQL batch job provides both at the cost of detection lag. An independently versioned artifact and queue-based inference could become useful if timeliness or audit requirements change.
