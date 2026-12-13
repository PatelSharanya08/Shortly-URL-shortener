# ADR-009 - Start with manual entries and CSV

## Status

Accepted

## Context

Businesses export campaign costs from multiple providers.

## Decision

Use one spend insertion path and tenant-scoped name matching for CSV.

## Alternatives Considered

Provider APIs or queued imports.

## Reasons

No third-party credentials are required. An external reference supports deduplication.

## Trade-offs

Synchronous imports accept partial success and reference-free retries can double count.

## Future Improvements

Add import history and provider reconciliation before scheduled ingestion.
