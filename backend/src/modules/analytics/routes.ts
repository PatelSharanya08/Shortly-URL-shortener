import { Router } from 'express';
import { z } from 'zod';
import { campaignReport, dates } from './report';
import { dailySnapshot } from './daily';
import { metricNames } from './metrics';
export const analyticsRoutes = Router();
analyticsRoutes.get('/report', async (req, res) => {
  res.json(await campaignReport(res.locals.w, req.query));
});
analyticsRoutes.get('/report.csv', async (req, res) => {
  const report = await campaignReport(res.locals.w, req.query);
  // Columns contain server-generated dates, metric identifiers and numbers.
  const csv = [
    ['bucket', 'currency', ...metricNames].join(','),
    ...report.series.map((r) =>
      [r.bucket, report.currency, ...metricNames.map((k) => r[k] ?? '')].join(','),
    ),
  ].join('\r\n');
  res.attachment('campaign-performance.csv').type('text/csv').send(csv);
});
analyticsRoutes.get('/daily', async (req, res) => {
  const { from, to } = dates.parse(req.query);
  res.json(await dailySnapshot(res.locals.w, z.uuid().parse(req.query.campaign), from, to));
});
