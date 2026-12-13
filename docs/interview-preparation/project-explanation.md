# Explain the project

**How would you describe a click end to end?** The API checks the public redirect bucket, resolves the destination from Redis or PostgreSQL, starts publishing a keyed click and sends a 302. A separate consumer enriches and persists it. The authenticated owner sees the count after ingestion.

## Explain a sale

A marketer creates a workspace, campaign and short link. UTM tags identify the source, medium and campaign at the destination. The redirect supplies a click ID, Kafka transports the observation and the consumer stores it. A merchant can submit a registration, purchase or other conversion with that click ID.

**How do clicks differ from unique visitors?** A person can click repeatedly. The pseudonym estimates one browser/network combination; shared IPs and changing devices limit the estimate.

**Why track spend?** Return on ad spend requires attributed revenue and advertising cost in comparable currencies. Clicks measure activity and cannot establish order value or cost.
