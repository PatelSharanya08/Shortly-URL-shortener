import { Router } from 'express';
import { createShortUrl, redirectShortUrl, getStats } from '../controllers/url.controller';
import { validateBody, createShortUrlSchema } from '../middleware/validate';
import { rateLimiter } from '../middleware/rateLimit';
import { authenticate } from '../middleware/authenticate';
import { env } from '../config/env';

const router = Router();

// Writes are expensive (DB insert) and more attractive to abuse
// (link-spam bots) — keep this tight by default.
const shortenRateLimit = rateLimiter({
  keyPrefix: 'shorten',
  capacity: env.rateLimit.shortenCapacity,
  refillPerSecond: env.rateLimit.shortenRefillPerSecond,
});

// Redirects are cheap once cached and need to stay responsive for
// legitimate high-traffic links — much more headroom by default.
const redirectRateLimit = rateLimiter({
  keyPrefix: 'redirect',
  capacity: env.rateLimit.redirectCapacity,
  refillPerSecond: env.rateLimit.redirectRefillPerSecond,
});

// authenticate placed FIRST, before rate limiting and body validation -- an unauthenticated
// request should get a clean 401 without spending any of the caller's rate-limit budget or
// doing validation work on a request that's getting rejected regardless.
router.post(
  '/api/v1/shorten',
  authenticate,
  shortenRateLimit,
  validateBody(createShortUrlSchema),
  createShortUrl
);

// Stats now requires auth too -- getStats itself does the ownership check (404, not 403,
// for a code the caller doesn't own -- see url.controller.ts).
router.get('/api/v1/urls/:shortCode/stats', authenticate, getStats);

// Deliberately NOT behind authenticate -- resolving a short link is the core public
// product function, anyone with the link should be able to follow it.
router.get('/:shortCode', redirectRateLimit, redirectShortUrl);

export default router;