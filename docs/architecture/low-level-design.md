# Request paths

## Creating a link

url.routes.ts applies authentication, the write bucket and validateBody before createShortUrl. The controller hashes an ordered tuple of authenticated owner, destination and normalized expiry. A timeout after a successful POST leaves the browser uncertain whether insertion succeeded. Reusing its key lets withIdempotency replay the response. SET NX EX acquires a 30-second lease only on an absent key. Redis executes each Lua script atomically. Both completion and failure cleanup compare the exact lease value, including its random token, so a delayed owner cannot overwrite or delete a successor. Completed responses retain the fingerprint for 24 hours. In-flight requests and mismatches return 409. PostgreSQL's unique key persists beyond Redis eviction. It prevents duplicate rows and the repository compares owner and payload before returning a previous row; this fallback can return 201.


```mermaid
flowchart TD
 POST --> Authenticate --> RateLimit --> Validate --> Key{Idempotency key?}
 Key -->|absent| Generate
 Key -->|present| Lock{SET NX}
 Lock -->|acquired| Generate --> Base62 --> Insert --> Response
 Lock -->|occupied| Compare{Matching completed request?}
 Compare -->|yes| Replay
 Compare -->|no| Conflict
```

## Resolving a link

UrlService.resolveShortCode uses cache-aside: getCachedUrl reads Redis first. A miss queries PostgreSQL; a valid row populates Redis. TTL is the key's remaining storage lifetime. setCachedUrl uses the smaller of 24 hours and remaining lifetime in milliseconds. Permanent links use the full cap. Absolute expiry travels with the destination and is checked on hits, including when Redis command latency delays TTL installation. Missing or expired rows get a 60-second negative entry. The v2 namespace invalidates old raw destinations by bypassing them. Future destination edits or revocations must invalidate this key, since a valid hit skips SQL.


```mermaid
flowchart TD
 GET --> Bucket --> Cache{Redis lookup}
 Cache -->|valid hit| Resolve
 Cache -->|negative or expired| Missing[404]
 Cache -->|miss or error| DB{Valid row?}
 DB -->|no| NegativeCache --> Missing
 DB -->|yes| Populate --> Resolve
 Resolve --> Redirect[302]
 Resolve --> Publish[Async send]
```

## Workspace writes and redirect attribution

modules/business/routes.ts loads the membership before running tenant routes. A campaign parameter loads its row with both IDs. The validated body supplies editable fields; SQL predicates use the authorized workspace. Workspace creation uses a data-modifying CTE to insert both workspace and owner or roll both back. Campaign status changes update one row. A date check applies to the complete stored row even for partial updates.

Campaign links use UrlService.createShortUrl. trackingUrl uses URLSearchParams.set for configured tags, replacing duplicate configured keys while preserving unrelated query parameters and fragments. A distinct click UUID is appended on each redirect. UTM tags describe marketing source, medium, campaign, term and creative content. They can be copied, lost or changed, so they describe a visit without proving a purchase.

Campaign link edits update SQL and invalidate the Redis v3 key. As with ordinary cache-aside, an overlapping miss can repopulate an older value. A failed invalidation can leave stale data until expiry. Stronger edit consistency would need versioned writes or bypassing the cache for mutable destinations. Expiry safeguards still apply.

spend.ts parses UTF-8 CSV synchronously, including escaped quotes and embedded newlines. Required headers are date, campaign_name, amount and currency. Names must resolve exactly once within the workspace. Rows are validated independently; malformed quoting rejects the file before inserts. Bad rows appear in the summary and unique reference conflicts increment duplicates. Imports are intentionally partial. Retrying rows without references can double count.
