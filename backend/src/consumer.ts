/**
 * Standalone consumer process — deliberately NOT part of server.ts.
 * This is the point of the exercise: the producer (inside the redirect
 * request path) and this consumer are two completely independent
 * processes. Either can be stopped, restarted, or scaled without the
 * other knowing or caring, as long as both can reach the same broker.
 *
 * Run with: npm run consumer  (in a separate terminal from `npm run dev`)
 */
import { kafka, ensureTopicExists } from './config/kafka';
import { env } from './config/env';
import { clickEventRepository } from './repositories/clickEvent.repository';
import { classifyDevice } from './utils/deviceParser';
import { lookupCountry } from './utils/geoLookup';

import { UAParser } from 'ua-parser-js';
import { z } from 'zod';
import { pool } from './config/db';

const enrichment = z.object({
  workspace_id: z.uuid().optional(),
  campaign_id: z.uuid().optional(),
  link_id: z.string().regex(/^\d+$/).optional(),
  visitor_key: z.string().nullable().optional(),
  country: z.string().optional(),
  utm_source: z.string().nullish(),
  utm_medium: z.string().nullish(),
  utm_campaign: z.string().nullish(),
});
const legacy = z.object({
  shortCode: z.string().min(1),
  clickedAt: z.iso.datetime(),
  userAgent: z.string().nullish(),
  referrer: z.string().nullish(),
  ipAddress: z.string().nullish(),
  event_id: z.undefined(),
  schema_version: z.undefined(),
  event_type: z.undefined(),
});
const contract = z
  .union([
    legacy.extend({
      ...enrichment.shape,
      event_id: z.uuid(),
      schema_version: z.union([z.literal(1), z.literal(2)]),
      event_type: z.literal('click.recorded'),
      occurred_at: z.iso.datetime(),
    }),
    legacy,
  ])
  .refine((event) => {
    const context = enrichment.parse(event);
    const keys = [context.workspace_id, context.campaign_id, context.link_id].filter(Boolean);
    return keys.length === 0 || keys.length === 3;
  }, 'Campaign context must contain all three identifiers');

async function main() {
  await ensureTopicExists(env.kafka.clickTopic);

  const consumer = kafka.consumer({ groupId: 'click-analytics-consumer' });

  // Retire historical raw addresses written by Phase 0. New deliveries never persist them.
  async function expireAddresses() {
    await pool.query(
      "UPDATE click_events SET ip_address=NULL WHERE ip_address IS NOT NULL AND clicked_at < now()-interval '30 days'",
    );
  }
  await expireAddresses();
  const cleanup = setInterval(
    () => expireAddresses().catch((err) => console.error('Click IP retention failed', err)),
    24 * 60 * 60 * 1000,
  );
  cleanup.unref();

  await consumer.connect();
  await consumer.subscribe({ topic: env.kafka.clickTopic, fromBeginning: true });

  console.log(`📊 Click analytics consumer started, listening on "${env.kafka.clickTopic}"`);

  let stopping = false;
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(cleanup);
    await consumer.disconnect();
    await pool.end();
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () =>
      shutdown().catch((err) => {
        console.error(err);
        process.exitCode = 1;
      }),
    );
  }

  await consumer.run({
    eachMessage: async ({ message, partition, topic }) => {
      if (!message.value) return;

      let event: z.infer<typeof contract>;
      try {
        event = contract.parse(JSON.parse(message.value.toString()));
      } catch (err) {
        console.error('Skipping malformed click event:', {
          topic,
          partition,
          offset: message.offset,
        });
        return;
      }

      // Enrichment happens HERE, not in the producer (the redirect handler) -- UA parsing
      // and geoIP lookup are cheap but non-zero work, and the redirect path's whole design
      // principle (Phase 2/3) is "stay fast, push anything non-essential to the async
      // side." classifyDevice/lookupCountry both handle undefined/null input gracefully
      // (return 'unknown'), which covers the older-message case above.
      const deviceType = classifyDevice(event.userAgent);
      const extra = enrichment.parse(event);
      const parsed = new UAParser(event.userAgent ?? '');
      const country = extra.country ?? lookupCountry(event.ipAddress);

      // NOTE: kafkajs auto-commits offsets after eachMessage resolves.
      // This gives us at-least-once delivery: if the process crashes
      // between the DB insert below succeeding and the offset commit
      // happening, this same event gets reprocessed on restart
      //
      // insert() now takes a single object (see clickEvent.repository.ts) rather than
      // the previous insert(shortCode, clickedAt) positional signature -- widened to carry
      // the enrichment fields alongside the two originals.
      await clickEventRepository.insert({
        eventId: event.event_id ?? `legacy:${topic}:${partition}:${message.offset}`,
        shortCode: event.shortCode,
        clickedAt: new Date(event.clickedAt),
        userAgent: event.userAgent ?? null,
        deviceType,
        country,
        referrer: event.referrer ?? null,
        ipAddress: null,
        extra,
        browser: parsed.getBrowser().name,
        os: parsed.getOS().name,
      });

      console.log(
        `[CONSUMED] click for ${event.shortCode} at ${event.clickedAt} ` +
          `(device=${deviceType}, country=${country})`,
      );
    },
  });
}

main().catch((err) => {
  console.error('Consumer crashed:', err);
  process.exit(1);
});
