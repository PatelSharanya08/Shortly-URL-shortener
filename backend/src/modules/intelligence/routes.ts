import { Router } from 'express';
import { z } from 'zod';
import { one, rows, BusinessError } from '../business/store';
import { filters } from '../analytics/report';
import { runInvestigation, scrub } from './runner';

const request = z
  .object({
    question: z.string().trim().min(3).max(1000),
    campaign: z.uuid().optional(),
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .strict();
export const intelligenceRoutes = Router();
const endpoint = '/investigations';
async function expire(workspace: string) {
  await rows(
    "UPDATE investigations SET status='failed',finished_at=now(),error='Worker interrupted; start a new investigation' WHERE workspace_id=$1 AND status='running' AND created_at<now()-interval '5 minutes'",
    [workspace],
  );
}
async function detail(w: string, id: string) {
  const investigation = await one('SELECT * FROM investigations WHERE workspace_id=$1 AND id=$2', [
    w,
    id,
  ]);
  const recommendations = await rows(
    "SELECT id,content,decision,decided_at,decided_by FROM investigation_recommendations WHERE workspace_id=$1 AND investigation_id=$2 ORDER BY content->>'title',id",
    [w, id],
  );
  return { ...investigation, recommendations };
}
intelligenceRoutes.get(endpoint, async (req, res) => {
  await expire(res.locals.w);
  const offset = z.coerce.number().int().min(0).default(0).parse(req.query.offset);
  res.json(
    await rows(
      'SELECT id,question,campaign_id,date_from,date_to,status,created_at FROM investigations WHERE workspace_id=$1 ORDER BY created_at DESC,id LIMIT 30 OFFSET $2',
      [res.locals.w, offset],
    ),
  );
});
intelligenceRoutes.get(endpoint + '/:id', async (req, res) => {
  await expire(res.locals.w);
  res.json(await detail(res.locals.w, z.uuid().parse(req.params.id)));
});
intelligenceRoutes.post(endpoint, async (req, res) => {
  const { question: raw, ...range } = request.parse(req.body);
  filters.parse(range);
  const workspace = res.locals.w,
    question = scrub(raw);
  if (range.campaign)
    await one('SELECT id FROM campaigns WHERE workspace_id=$1 AND id=$2', [
      workspace,
      range.campaign,
    ]);
  const record = await one(
    'INSERT INTO investigations(workspace_id,created_by,campaign_id,date_from,date_to,question) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
    [workspace, req.userId, range.campaign, range.from, range.to, question],
  );
  await runInvestigation(record.id, { workspace, ...range }, question);
  res.status(201).json(await detail(workspace, record.id));
});
intelligenceRoutes.patch('/recommendations/:id', async (req, res) => {
  if (!['owner', 'admin'].includes(res.locals.role))
    throw new BusinessError(403, 'Owner or administrator access required');
  const { decision } = z
    .object({ decision: z.enum(['approved', 'rejected', 'dismissed']) })
    .strict()
    .parse(req.body);
  const id = z.uuid().parse(req.params.id),
    workspace = res.locals.w;
  const [updated] = await rows(
    "UPDATE investigation_recommendations SET decision=$3,decided_by=$4,decided_at=now() WHERE workspace_id=$1 AND id=$2 AND decision='pending' RETURNING id,decision,decided_at",
    [workspace, id, decision, req.userId],
  );
  if (updated) {
    res.json(updated);
    return;
  }
  const existing = await one(
    'SELECT id,decision,decided_at FROM investigation_recommendations WHERE workspace_id=$1 AND id=$2',
    [workspace, id],
  );
  if (existing.decision !== decision)
    throw new BusinessError(409, 'A decision has already been recorded');
  res.json(existing);
});
