# ADR-008 - Use observed last-click evidence

## Status

Accepted

## Context

Businesses need purchases captured even when traffic identity is missing.

## Decision

Use a merchant-supplied click ID in the workspace. Credit the latest eligible click sharing the anchor ID or its visitor key in the supplied campaign and optional link scope.

## Alternatives Considered

First-click, direct-ID-only or multi-touch attribution.

## Reasons

A bounded SQL query records an explainable credited click ID.

## Trade-offs

Cookie restrictions, cross-device activity, shared networks and consumer lag can change results.

## Future Improvements

Consider consented first-party identifiers and late-event reconciliation.
