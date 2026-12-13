# Click delivery

publishClickEvent in config/kafka.ts sends to KAFKA_CLICK_TOPIC (example configuration `link.clicked`). Each topic partition is an ordered log. The shortCode key routes clicks for a link to one partition. Topic creation requests three partitions and one replica. Kafka distributes partitions among members of click-analytics-consumer. PostgreSQL serves indexed, owner-scoped queries across those events.

```json
{"event_id":"889369ad-042d-4f44-a73e-c93ab6375255","event_type":"click.recorded","schema_version":1,"occurred_at":"2026-12-13T10:30:00Z","shortCode":"Ab12Cd","clickedAt":"2026-12-13T10:30:00Z","userAgent":null,"referrer":null,"ipAddress":null}
```

consumer.ts validates the envelope, derives device and country and awaits clickEventRepository.insert. KafkaJS periodically commits processed offsets after successful handling. A crash between insert and commit can deliver the same record again; ON CONFLICT (event_id) DO NOTHING makes this harmless for identified events. Invalid messages are skipped with location logged. SQL failures escape the handler. SIGTERM and SIGINT disconnect the consumer and close its SQL pool. Independent publication keeps redirect latency independent of the consumer and its database writes. Producer failure can lose a click. An outbox and dead-letter workflow would address different gaps if delivery requirements tighten.

```mermaid
sequenceDiagram
 participant API
 participant Kafka
 participant Consumer
 participant PostgreSQL
 API->>Kafka: send click keyed by shortCode
 Kafka->>Consumer: deliver partition offset
 Consumer->>PostgreSQL: insert enriched event on conflict do nothing
 PostgreSQL-->>Consumer: success
 Consumer->>Kafka: commit processed offsets
```

## Version 2 campaign clicks

Topic, group, key and at-least-once processing retain their Phase 0 settings. config/kafka.ts publishes the context observed at redirect time, including cache hits. A campaign record on link.clicked resembles:

```json
{"event_type":"click.recorded","schema_version":2,"event_id":"889369ad-042d-4f44-a73e-c93ab6375255","shortCode":"Ab12Cd","clickedAt":"2026-12-13T10:30:00Z","occurred_at":"2026-12-13T10:30:00Z","workspace_id":"0c803509-7e09-4b26-8c09-92d692d63c48","campaign_id":"bfd5aa23-2d9a-4183-a753-251dcee27dd8","link_id":"39111111111111111","utm_source":"newsletter","utm_medium":"email","utm_campaign":"winter","utm_term":null,"utm_content":null,"visitor_key":null,"country":"unknown","referrer":"https://example.com","userAgent":null,"ipAddress":null}
```

Standalone events omit the campaign context. Consumer.ts accepts legacy, v1 and v2 envelopes, parses browser, OS and device, and persists source, medium and campaign. GeoIP yields an approximate country or unknown. A duplicate Kafka delivery encounters the existing event ID. Conversions enter PostgreSQL through authenticated HTTP independently of Kafka. A consumer lagging behind checkout can leave an otherwise valid conversion unattributed.

```mermaid
flowchart TD
  GET --> Cache{Valid cache hit?}
  Cache -->|yes| Context
  Cache -->|miss| DB[Read urls and check expiry] --> Context
  Context --> UUID[Generate click ID]
  UUID --> Location[302 with UTM and shortly_click_id]
  UUID --> Kafka[Publish v2 event]
  Kafka --> Parse[Consumer parses UA] --> SQL[Insert on event ID conflict do nothing]
```

## Traffic assessment after click persistence

The consumer still materializes click.recorded into click_events. The Python batch worker reads completed campaign windows from those durable rows and writes assessments in separate transactions. Its failure cannot interrupt redirection or Kafka offset handling. New arrivals remain visibly unassessed until a later pass. [Traffic quality flow](../diagrams/traffic-quality-flow.mmd).
