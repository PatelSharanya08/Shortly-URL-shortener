import { Request, Response, NextFunction } from 'express';
import { analyticsService, NotOwnedError } from '../services/analytics.service';

// Your real types/api.ts has `message: string` as REQUIRED on ApiError (not optional, as
// I'd assumed before seeing that file) -- every error response below now includes one,
// so the frontend's ApiRequestError (which reads body.message) never renders "undefined".

export const analyticsController = {
  async getSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // req.userId is set by the `authenticate` middleware -- guaranteed present since this
      // route is mounted behind it (see analytics.routes.ts). Non-null assertion is safe here.
      const userId = req.userId!;
      const shortCode = typeof req.query.shortCode === 'string' ? req.query.shortCode : undefined;
      const summary = await analyticsService.getSummary(userId, shortCode);
      res.status(200).json(summary);
    } catch (err) {
      if (err instanceof NotOwnedError) {
        // 404, not 403 -- same reasoning as the /stats ownership check: don't confirm
        // to a caller that a short code they don't own exists at all.
        res.status(404).json({ error: 'not_found', message: 'Short URL not found' });
        return;
      }
      next(err);
    }
  },

  async getTimeSeries(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.userId!;
      const shortCode = typeof req.query.shortCode === 'string' ? req.query.shortCode : undefined;
      const interval = typeof req.query.interval === 'string' ? req.query.interval : 'day';
      const series = await analyticsService.getTimeSeries(userId, interval, shortCode);
      res.status(200).json({ interval, series });
    } catch (err) {
      if (err instanceof NotOwnedError) {
        res.status(404).json({ error: 'not_found', message: 'Short URL not found' });
        return;
      }
      if (err instanceof Error && err.message.startsWith('interval must be')) {
        res.status(400).json({ error: 'validation_error', message: err.message });
        return;
      }
      next(err);
    }
  },

  async getAnomalies(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.userId!;
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const anomalies = await analyticsService.getAnomalies(userId, limit);
      res.status(200).json({ anomalies });
    } catch (err) {
      next(err);
    }
  },
};