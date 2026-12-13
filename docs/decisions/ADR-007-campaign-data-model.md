# ADR-007 - Extend existing URL ownership

## Status

Accepted

## Context

Campaigns have multiple links and old standalone codes must still resolve.

## Decision

Add optional workspace, campaign and UTM columns to urls. Query campaign_links as a view.

## Alternatives Considered

Separate one-to-one metadata or duplicate redirect fields in campaign_links.

## Reasons

One atomic insert creates a globally unique short code. No synchronization between two destination columns.

## Trade-offs

Standalone rows have nullable fields and business links use decimal-string IDs.

## Future Improvements

Model configuration revisions if historical link edits become important.
