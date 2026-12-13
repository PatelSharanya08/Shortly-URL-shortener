import express from 'express';
import cors from 'cors';
import businessRoutes,{ingestion} from './modules/business/routes';
import urlRoutes from './routes/url.routes';
import authRoutes from './routes/auth.routes';
import analyticsRoutes from './routes/analytics.routes';
import { errorHandler } from './middleware/errorHandler';
import { env } from './config/env';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.corsOrigin,
      exposedHeaders: ['X-Cache', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'Retry-After'],
    })
  );
  app.use(express.json());

  // Registered before urlRoutes: /:shortCode is a greedy dynamic segment
  // and would otherwise match "/health" as a short code lookup.
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // Same reasoning as /health, one level up: urlRoutes' /:shortCode is mounted at the
  // ROOT path with no prefix (see url.routes.ts), so it's a candidate match for any
  // single-segment path Express sees -- but /api/v1/auth/register is multi-segment, and
  // Express's router matches the more specific mounted prefix (/api/v1/auth) rather than
  // falling through to a root-mounted single-segment param route. Registration order still
  // matters in general with root-mounted greedy routes, so this is kept before urlRoutes
  // as the safe, explicit convention -- verified live against a real Express instance:
  // /api/v1/auth/register, /api/v1/analytics/summary, and /health all resolve correctly in
  // this order, and /:shortCode still catches real short codes registered afterward.
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/analytics', analyticsRoutes);

  app.use('/api/v1/events',ingestion);
  app.use('/api/v1/workspaces',businessRoutes);
  app.use(urlRoutes);

  // Must be registered last — Express identifies error middleware
  // by its 4-argument signature, and order matters for the catch-all.
  app.use(errorHandler);

  return app;
}