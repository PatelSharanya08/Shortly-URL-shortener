# ADR-003: Kafka

## Status

Accepted

## Context

Enriching clicks inside a redirect adds latency.

## Decision

Publish keyed clicks and consume them separately.

## Alternatives Considered

Insert clicks directly in the redirect service.

## Reasons

Consumers can catch up independently and replay offsets.

## Trade-offs

The broker adds operations and stats lag.

## Future Improvements

Consider an outbox for guaranteed publication.
