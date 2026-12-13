# Database interview questions

**Why PostgreSQL and UUIDs?** Membership, ownership, campaigns and spend form a relational model. PostgreSQL enforces dependencies and sums exact decimal costs. UUIDs let the application identify business entities independently of deployment or row order. Link IDs retain the existing Snowflake format.

**How do foreign keys isolate tenants?** A spend record could reference a real workspace and an unrelated real campaign. Its composite foreign key to campaigns(workspace_id,id) requires both values to match the same parent row. Authorization separately determines who may read the record.

**Why JSONB?** Conversion metadata varies by merchant. Known fields such as money and occurrence time remain typed. The original validated request is also JSONB so idempotency comparison ignores JSON object key ordering.

**What changes at millions of clicks?** Inspect plans for the workspace/visitor/time index and measure write cost. Evaluate time partitioning, retention and reporting aggregates before adding more services.

## Explain the analytics query

**Why UNION ALL instead of a join by campaign?** A campaign with ten clicks and two spend rows would get twenty joined rows. The reporting view preserves one fact per input; filtered aggregates reduce each kind to the requested grain.

**Why is a monthly unique count different from a sum of daily uniques?** A returning visitor contributes on multiple dates. COUNT(DISTINCT visitor_key) must run at the requested grain. The dashboard queries raw events while daily snapshots serve explicit day-level reads.

**How do you compare periods across DST?** Convert both local midnight endpoints independently to timestamptz. Compare equal calendar-day spans. Hourly buckets use elapsed instants; a 25-hour local day has 25 buckets.

**What makes the rebuild idempotent?** One transaction replaces all campaign-day rows for a workspace and date range. It removes groups that disappeared after deleting spend. An advisory lock serializes concurrent rebuilds and rollback preserves the last committed snapshot.

**Why index workspace and time together?** Every report has tenant equality and a bounded time range. The index can narrow those rows before grouping. For a slow report inspect actual rows, buffer reads, distinct/sort spills and join multiplicity in EXPLAIN ANALYZE before adding a new index. Each extra click index adds consumer write cost.

**Why can ROAS be unavailable despite recorded purchases?** Only attributed purchase values count toward the numerator, and the denominator needs recorded nonzero spend. A source filter has no defensible spend allocation. Mixing currencies also invalidates a sum.

**Why avoid averaging campaign ROAS?** A small campaign and a large one would receive equal weight. Sum compatible attributed revenue and spend at the desired grain, then divide. The service also keeps valued leads out of purchase revenue.
