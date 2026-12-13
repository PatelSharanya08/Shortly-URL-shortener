# ADR-001: PostgreSQL

## Status

Accepted

## Context

Links need durable ownership and unique codes.

## Decision

Keep users, URLs and click history in PostgreSQL.

## Alternatives Considered

MongoDB with indexes and application joins.

## Reasons

Foreign keys, unique constraints and SQL aggregations fit the existing relationships.

## Trade-offs

Consumer writes compete with application queries.

## Future Improvements

Inspect query plans before partitioning click history.
