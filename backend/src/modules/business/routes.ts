import {intelligenceRoutes} from '../intelligence/routes';
import {qualityRoutes} from '../quality/routes';
import {analyticsRoutes} from '../analytics/routes';
import { authorizeWorkspace } from '../../middleware/authorizeWorkspace';
import express, { Router, ErrorRequestHandler } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate';
import { urlService } from '../../services/url.service';
import { env } from '../../config/env';
import { cacheKey } from '../../repositories/url.cache';
import { redis } from '../../config/redis';
import * as S from './schema';
import { BusinessError, one, rows, updateFields } from './store';
import { trackingUrl } from './tracking';
import { recordConversion } from './conversions';
import { importSpend, insertSpend } from './spend';

const router = Router();
router.use(authenticate);
router.get('/', async (req, res) => {
  res.json(
    await rows(
      'SELECT w.*,m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.created_at',
      [req.userId],
    ),
  );
});
router.post('/', async (req, res) => {
  const s = S.workspace.parse(req.body);
  res.status(201).json(
    await one(
      `WITH w AS (INSERT INTO workspaces(name,business_name,timezone,currency) VALUES($1,$2,$3,$4) RETURNING *),
 m AS (INSERT INTO workspace_members(workspace_id,user_id,role) SELECT id,$5,'owner' FROM w) SELECT * FROM w`,
      [s.name, s.business_name, s.timezone, s.currency, req.userId],
    ),
  );
});
router.use('/:workspaceId', authorizeWorkspace);
const tenant = Router();
tenant.use('/intelligence',intelligenceRoutes);
tenant.use('/analytics',analyticsRoutes);
tenant.use('/traffic-quality',qualityRoutes);
router.use('/:workspaceId', tenant);
tenant.get('/', async (_req, res) => {
  res.json(await one('SELECT * FROM workspaces WHERE id=$1', [res.locals.w]));
});
tenant.patch('/', async (req, res) => {
  if (!['owner', 'admin'].includes(res.locals.role))
    throw new BusinessError(403, 'Administrator access required');
  res.json(
    await updateFields(
      'workspaces',
      'id',
      res.locals.w,
      res.locals.w,
      S.workspace.partial().parse(req.body),
    ),
  );
});
tenant.get('/members', async (_req, res) => {
  res.json(
    await rows(
      'SELECT m.user_id,u.name,u.email,m.role,m.joined_at FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE workspace_id=$1',
      [res.locals.w],
    ),
  );
});
tenant.post('/members', async (req, res) => {
  if (res.locals.role !== 'owner') throw new BusinessError(403, 'Owner access required');
  const data = z
    .object({ email: z.email(), role: z.enum(['admin', 'member', 'viewer']) })
    .parse(req.body);
  const user = await one('SELECT id FROM users WHERE email=$1', [data.email]);
  res
    .status(201)
    .json(
      await one(
        'INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3) RETURNING *',
        [res.locals.w, user.id, data.role],
      ),
    );
});
tenant.get('/campaigns', async (req, res) => {
  const q = z
    .object({ status: S.status.optional(), search: z.string().max(160).optional() })
    .parse(req.query);
  res.json(
    await rows(
      "SELECT * FROM campaigns WHERE workspace_id=$1 AND ($2::text IS NULL OR status=$2) AND name ILIKE '%' || $3 || '%' ORDER BY created_at DESC",
      [res.locals.w, q.status, q.search ?? ''],
    ),
  );
});
tenant.post('/campaigns', async (req, res) => {
  const c = S.campaign.parse(req.body);
  res.status(201).json(
    await one(
      `INSERT INTO campaigns(workspace_id,name,description,objective,channel,budget,currency,start_date,end_date,status,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        res.locals.w,
        c.name,
        c.description,
        c.objective,
        c.channel,
        c.budget,
        c.currency,
        c.start_date,
        c.end_date,
        c.status,
        req.userId,
      ],
    ),
  );
});
tenant.param('cid', async (_req, res, next, value) => {
  res.locals.c = await one('SELECT * FROM campaigns WHERE workspace_id=$1 AND id=$2', [
    res.locals.w,
    z.uuid().parse(value),
  ]);
  next();
});
tenant.get('/campaigns/:cid', (_req, res) => {
  res.json(res.locals.c);
});
tenant.patch('/campaigns/:cid', async (req, res) => {
  const fields = S.campaign.partial().parse(req.body);
  // Zod defaults belong to creation; PATCH only updates supplied fields.
  res.json(
    await updateFields(
      'campaigns',
      'workspace_id',
      res.locals.c.id,
      res.locals.w,
      Object.fromEntries(Object.entries(fields).filter(([k]) => k in req.body)),
    ),
  );
});
tenant.delete('/campaigns/:cid', async (_req, res) => {
  res.json(
    await updateFields('campaigns', 'workspace_id', res.locals.c.id, res.locals.w, {
      status: 'archived',
    }),
  );
});
function present(row: Record<string, unknown> & { destination_url?: string; short_code?: string }) {
  return {
    ...row,
    shortUrl: env.baseUrl + '/' + row.short_code,
    trackingUrl: trackingUrl(String(row.destination_url), S.tags.parse(row)),
  };
}
tenant.get('/campaigns/:cid/links', async (_req, res) => {
  res.json(
    (
      await rows(
        'SELECT * FROM campaign_links WHERE workspace_id=$1 AND campaign_id=$2 ORDER BY created_at DESC',
        [res.locals.w, res.locals.c.id],
      )
    ).map(present),
  );
});
tenant.post('/campaigns/:cid/links', async (req, res) => {
  const { longUrl, expiresAt, ...tags } = S.link.parse(req.body);
  const result = await urlService.createShortUrl({
    longUrl,
    expiresAt,
    userId: req.userId!,
    campaign: { ...tags, workspace_id: res.locals.w, campaign_id: res.locals.c.id },
  });
  res
    .status(201)
    .json(
      present(
        await one('SELECT * FROM campaign_links WHERE workspace_id=$1 AND short_code=$2', [
          res.locals.w,
          result.shortCode,
        ]),
      ),
    );
});
tenant.get('/links/:id', async (req, res) => {
  res.json(
    present(
      await one('SELECT * FROM campaign_links WHERE workspace_id=$1 AND id=$2', [
        res.locals.w,
        S.linkId.parse(req.params.id),
      ]),
    ),
  );
});
tenant.patch('/links/:id', async (req, res) => {
  const { longUrl, ...tags } = S.link.omit({ expiresAt: true }).partial().parse(req.body);
  const row = await updateFields(
    'urls',
    'workspace_id',
    S.linkId.parse(req.params.id),
    res.locals.w,
    { ...tags, ...(longUrl ? { long_url: longUrl } : {}) },
  );
  await redis.del(cacheKey(row.short_code));
  res.json(
    present(
      await one('SELECT * FROM campaign_links WHERE workspace_id=$1 AND id=$2', [
        res.locals.w,
        row.id,
      ]),
    ),
  );
});
const ingestConversion: express.RequestHandler = async (req, res) => {
  const result = await recordConversion(res.locals.w, S.conversion.parse(req.body));
  res.status(result.created ? 201 : 200).json(result.row);
};
tenant.post('/events/conversions', ingestConversion);
tenant.get('/events/conversions', async (req, res) => {
  const c = z.uuid().optional().parse(req.query.campaign_id);
  res.json(
    await rows(
      'SELECT event_id,campaign_id,link_id,event_type,external_event_id,value,currency,occurred_at,attributed_click_event_id,attribution_model,metadata FROM conversion_events WHERE workspace_id=$1 AND ($2::uuid IS NULL OR campaign_id=$2) ORDER BY occurred_at DESC',
      [res.locals.w, c],
    ),
  );
});
tenant.get('/campaigns/:cid/spend', async (req, res) => {
  const q = z
    .object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
    .parse(req.query);
  res.json(
    await rows(
      'SELECT * FROM campaign_spend WHERE workspace_id=$1 AND campaign_id=$2 AND ($3::date IS NULL OR spend_date>=$3) AND ($4::date IS NULL OR spend_date<=$4) ORDER BY spend_date DESC',
      [res.locals.w, res.locals.c.id, q.from, q.to],
    ),
  );
});
tenant.post('/campaigns/:cid/spend', async (req, res) => {
  const [record] = await insertSpend(res.locals.w, res.locals.c.id, S.spend.parse(req.body));
  if (!record) throw new BusinessError(409, 'Duplicate spend reference');
  res.status(201).json(record);
});
tenant.patch('/spend/:id', async (req, res) => {
  const data = S.spend.partial().parse(req.body);
  res.json(
    await updateFields(
      'campaign_spend',
      'workspace_id',
      z.uuid().parse(req.params.id),
      res.locals.w,
      Object.fromEntries(Object.entries(data).filter(([k]) => k in req.body)),
    ),
  );
});
tenant.delete('/spend/:id', async (req, res) => {
  await one('DELETE FROM campaign_spend WHERE workspace_id=$1 AND id=$2 RETURNING id', [
    res.locals.w,
    z.uuid().parse(req.params.id),
  ]);
  res.sendStatus(204);
});
tenant.post('/spend/import', express.text({ type: 'text/csv', limit: '1mb' }), async (req, res) => {
  if (typeof req.body !== 'string') throw new BusinessError(415, 'Send text/csv');
  res.json(await importSpend(res.locals.w, req.body));
});
const errors: ErrorRequestHandler = (err, _req, res, next) => {
  if (err instanceof z.ZodError)
    res
      .status(400)
      .json({ message: err.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ') });
  else if (err instanceof BusinessError) res.status(err.status).json({ message: err.message });
  else if (err.code === '23514')
    res.status(400).json({ message: 'Invalid field combination. Check dates and amounts.' });
  else if (err.code === '23505') res.status(409).json({ message: 'Resource already exists' });
  else next(err);
};
router.use(errors);
// Website integrations can select the workspace in a header on the ingestion URL.
export const ingestion = Router();
ingestion.post('/conversions', authenticate, authorizeWorkspace, ingestConversion);
ingestion.use(errors);
export default router;
