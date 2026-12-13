# Foundation and handoff

SnowflakeGenerator uses milliseconds since 2024-01-01 UTC in the high 41 bits, a 10-bit worker number and a 12-bit counter. A new millisecond resets the counter. Unique workers can generate concurrently without a database round trip. The API rejects invalid worker numbers and backward time. At 4096 IDs in one millisecond nextAvailableId yields on a timer and retries, rechecking shared state. Base62 encodes the same integer and alphabet as earlier links.

```mermaid
flowchart LR
 Clock --> Timestamp
 Timestamp --> Pack
 Worker --> Pack
 Sequence --> Pack
 Pack --> Base62
```

Compared with UUIDs this produces compact codes but reveals approximate ordering and needs worker assignment. A database sequence simplifies coordination at the cost of a database dependency for allocation. Worker reuse across restarts requires a clock ahead of the previous worker's last timestamp.

For Phase 1, agree on campaign ownership and link membership, define metrics and privacy requirements, then design a migration alongside existing users and urls. Preserve the redirect contract and version any new event fields. Decide on delivery guarantees before using click counts for business decisions.

## Handoff implemented

The [Phase 1 guide](phase-1-campaign-management.md) covers the migration, campaign model and conversion ingestion now available.
