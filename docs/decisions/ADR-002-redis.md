# ADR-002: Redis

## Status

Accepted

## Context

Redirect lookups and concurrent requests require shared short-lived state.

## Decision

Use cache-aside, token buckets and token-owned leases.

## Alternatives Considered

Per-process maps or database locks.

## Reasons

A single Lua execution coordinates API replicas.

## Trade-offs

Outages increase SQL traffic and remove throttling.

## Future Improvements

Measure eviction and plan invalidation before allowing link edits.
