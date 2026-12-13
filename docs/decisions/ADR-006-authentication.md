# ADR-006 - Use expiring bearer tokens with logout revocation

## Status

Accepted

## Context

The existing browser uses JWTs and merchant servers need authenticated ingestion.

## Decision

Use Argon2id and a signed expiring JWT. A random jti distinguishes sessions; PostgreSQL stores revoked token digests.

## Alternatives Considered

Opaque cookie sessions or managed identity.

## Reasons

Preserves bearer compatibility and makes logout effective across replicas.

## Trade-offs

Revocation adds a SQL read. Script-accessible local storage increases XSS impact.

## Future Improvements

Evaluate HTTP-only browser sessions and scoped integration credentials.
