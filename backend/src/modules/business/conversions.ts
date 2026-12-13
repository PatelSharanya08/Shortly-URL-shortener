import { z } from 'zod';
import { conversion } from './schema';
import { one, BusinessError, rows } from './store';

const days = Number(process.env.ATTRIBUTION_WINDOW_DAYS ?? 7);
if (!Number.isInteger(days) || days < 1 || days > 365)
  throw new Error('Invalid ATTRIBUTION_WINDOW_DAYS');

export async function recordConversion(workspace: string, input: z.infer<typeof conversion>) {
  const campaign = input.link_id
    ? (
        await one('SELECT campaign_id FROM campaign_links WHERE workspace_id=$1 AND id=$2', [
          workspace,
          input.link_id,
        ])
      ).campaign_id
    : input.campaign_id;
  if (input.campaign_id && campaign !== input.campaign_id)
    throw new BusinessError(400, 'Campaign and link disagree');
  await one('SELECT id FROM campaigns WHERE workspace_id=$1 AND id=$2', [workspace, campaign]);
  // A landing page passes its shortly_click_id through checkout. Only clicks in the
  // supplied campaign (and link, when specified) are eligible for that conversion.
  const [click] = input.click_id
    ? await rows(
        `
   SELECT c.event_id,c.link_id FROM click_events anchor JOIN click_events c
   ON c.workspace_id=anchor.workspace_id AND (c.event_id=anchor.event_id OR c.visitor_key=anchor.visitor_key)
   WHERE anchor.workspace_id=$1 AND anchor.event_id=$2 AND anchor.clicked_at<=$3
   AND c.campaign_id=$4 AND ($5::bigint IS NULL OR c.link_id=$5)
   AND c.clicked_at BETWEEN $3::timestamptz - $6 * interval '1 day' AND $3::timestamptz
   ORDER BY c.clicked_at DESC,c.event_id DESC LIMIT 1`,
        [workspace, input.click_id, input.occurred_at, campaign, input.link_id, days],
      )
    : [];
  const inserted = await rows(
    `INSERT INTO conversion_events(workspace_id,event_id,campaign_id,link_id,event_type,external_event_id,value,currency,occurred_at,attributed_click_event_id,attribution_model,metadata,request_body)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING RETURNING *`,
    [
      workspace,
      input.event_id,
      campaign,
      click?.link_id ?? input.link_id,
      input.event_type,
      input.external_event_id,
      input.value,
      input.currency,
      input.occurred_at,
      click?.event_id,
      click ? 'last_click' : 'unattributed',
      input.metadata,
      input,
    ],
  );
  const row =
    inserted[0] ??
    (
      await rows(
        'SELECT * FROM conversion_events WHERE workspace_id=$1 AND event_id=$2 AND request_body=$3::jsonb',
        [workspace, input.event_id, input],
      )
    )[0];
  if (!row) throw new BusinessError(409, 'Event ID already used for another conversion');
  delete row.request_body;
  return { row, created: !!inserted.length };
}
