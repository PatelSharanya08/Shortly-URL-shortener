# ADR-005 - Share PostgreSQL and enforce workspace membership

## Status

Accepted

## Context

An account may represent several businesses.

## Decision

Scope business SQL by workspace, verify membership and enforce composite foreign keys.

## Alternatives Considered

Database-per-tenant or schema-per-tenant.

## Reasons

One schema and migration path fits the prototype. Constraints independently enforce relationship consistency.

## Trade-offs

Every management query needs a tenant predicate.

## Future Improvements

Evaluate row-level security and tenant resource quotas.
