import { z } from 'zod';
import { createShortUrlSchema } from '../../middleware/validate';
export const label = z.string().trim().min(1).max(160);
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const money = z.number().nonnegative().max(9999999999999.99).multipleOf(0.01);
export const workspace = z.object({
  name: label,
  business_name: label,
  currency,
  timezone: label.refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid timezone'),
});
export const status = z.enum(['draft', 'active', 'paused', 'completed', 'archived']);
export const campaign = z.object({
  name: label,
  description: z.string().max(4000).default(''),
  objective: z.enum(['traffic', 'leads', 'sales', 'registrations', 'engagement', 'custom']),
  channel: z.enum([
    'organic_social',
    'paid_social',
    'search',
    'email',
    'referral',
    'direct',
    'other',
  ]),
  budget: money,
  currency,
  start_date: z.iso.date().nullable().optional(),
  end_date: z.iso.date().nullable().optional(),
  status: status.default('draft'),
});
export const tags = z.object({
  utm_source: label.nullish(),
  utm_medium: label.nullish(),
  utm_campaign: label.nullish(),
  utm_term: label.nullish(),
  utm_content: label.nullish(),
});
export const link = createShortUrlSchema.extend(tags.shape);
export const spend = z.object({
  spend_date: z.iso.date(),
  amount: money,
  currency,
  source: label.default('manual'),
  external_reference: label.nullish(),
});
export const linkId = z
  .string()
  .regex(/^\d{1,19}$/)
  .refine((s) => s.length < 19 || (s.length === 19 && s <= '9223372036854775807'));
export const conversion = z
  .object({
    event_id: z.uuid(),
    campaign_id: z.uuid().optional(),
    link_id: linkId.optional(),
    event_type: label,
    external_event_id: label.optional(),
    value: money.optional(),
    currency: currency.optional(),
    occurred_at: z.iso.datetime({ offset: true }),
    click_id: z.uuid().optional(),
    metadata: z.record(z.string(), z.json()).default({}),
  })
  .refine((v) => v.campaign_id || v.link_id, 'Supply a campaign or link')
  .refine((v) => v.value === undefined || v.currency, 'Supply currency with value');
