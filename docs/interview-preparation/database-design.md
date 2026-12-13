# Database interview questions

**Why PostgreSQL and UUIDs?** Membership, ownership, campaigns and spend form a relational model. PostgreSQL enforces dependencies and sums exact decimal costs. UUIDs let the application identify business entities independently of deployment or row order. Link IDs retain the existing Snowflake format.

**How do foreign keys isolate tenants?** A spend record could reference a real workspace and an unrelated real campaign. Its composite foreign key to campaigns(workspace_id,id) requires both values to match the same parent row. Authorization separately determines who may read the record.

**Why JSONB?** Conversion metadata varies by merchant. Known fields such as money and occurrence time remain typed. The original validated request is also JSONB so idempotency comparison ignores JSON object key ordering.

**What changes at millions of clicks?** Inspect plans for the workspace/visitor/time index and measure write cost. Evaluate time partitioning, retention and reporting aggregates before adding more services.
