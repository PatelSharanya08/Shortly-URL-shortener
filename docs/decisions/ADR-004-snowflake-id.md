# ADR-004: Snowflake ID

## Status

Accepted

## Context

Every new URL needs a compact unique identifier.

## Decision

Pack timestamp, worker and sequence then encode with Base62.

## Alternatives Considered

Database sequence or random UUID.

## Reasons

Local allocation preserves compact roughly ordered codes.

## Trade-offs

Workers must have distinct IDs and healthy clocks.

## Future Improvements

Assign worker IDs from deployment identities.
