import { createHash } from 'crypto';
import { z } from 'zod';
import { Request, Response, NextFunction } from 'express';
import { urlService } from '../services/url.service';
import { withIdempotency, IdempotencyConflictError } from '../utils/idempotency';

export async function createShortUrl(req: Request, res: Response, next: NextFunction) {
  try {
    const idempotencyKey = req.header('Idempotency-Key');
    // Set by the `authenticate` middleware, now required on this route (url.routes.ts) --
    // req.userId! is safe here since this handler is unreachable without a valid token.
    const userId = req.userId!;

    if (!idempotencyKey) {
      // No key provided — proceed without idempotency protection.
      const result = await urlService.createShortUrl({ ...req.body, userId });
      return res.status(201).json(result);
    }

    if (!z.uuid().safeParse(idempotencyKey).success) return res.status(400).json({ message: 'Idempotency-Key must be a UUID' });
    const fingerprint = createHash('sha256').update(JSON.stringify([userId, req.body.longUrl, req.body.expiresAt ? new Date(req.body.expiresAt).toISOString() : null])).digest('hex');
    const { result, replayed } = await withIdempotency(idempotencyKey.toLowerCase(), fingerprint, () =>
      urlService.createShortUrl({ ...req.body, userId, idempotencyKey })
    );

    // 200 on replay (nothing new was created) vs 201 on first creation.
    res.status(replayed ? 200 : 201).json(result);
  } catch (err) {
    if (err instanceof IdempotencyConflictError) {
      return res.status(409).json({ error: 'Conflict', message: err.message });
    }
    next(err);
  }
}

export async function getStats(req: Request, res: Response, next: NextFunction) {
  try {
    const shortCode = String(req.params.shortCode);
    const userId = req.userId!; // set by `authenticate`, required on this route now
    const stats = await urlService.getStats(shortCode);

    if (!stats) {
      return res.status(404).json({ error: 'NotFound', message: 'Short URL not found' });
    }

    // Ownership check: 404, not 403, for a code that exists but isn't the caller's --
    // same reasoning as the auth module's other ownership checks (don't confirm to an
    // unauthorized caller that a given short code exists at all).
    // MERGE NOTE: this assumes urlService.getStats()'s return value includes a `userId`
    // field identifying the owner. If it doesn't yet, add it there — see
    // MERGE_NOTES_existing_files.ts for the exact shape expected.
    if (stats.userId !== userId) {
      return res.status(404).json({ error: 'NotFound', message: 'Short URL not found' });
    }

    // Strip userId before responding -- it's an internal ownership field, not part of
    // the public stats contract callers should rely on.
    const { userId: _owner, ...publicStats } = stats;
    res.status(200).json(publicStats);
  } catch (err) {
    next(err);
  }
}

export async function redirectShortUrl(req: Request, res: Response, next: NextFunction) {
  try {
    const shortCode = String(req.params.shortCode);

    // Captured here, not deeper in the service layer, because these are HTTP-specific --
    // the service layer stays framework-agnostic (no Express Request type in its
    // signature) everywhere else in this codebase, and this keeps that consistent.
    // req.ip requires `app.set('trust proxy', ...)` once this sits behind a load balancer
    // in AWS (Phase 6) -- otherwise every click looks like it came from the proxy's IP,
    // which would silently break the anomaly-detection features (module 3) that key on
    // source IP.
    const clickContext = {
      userAgent: req.headers['user-agent'] ?? null,
      referrer: (req.headers['referer'] ?? req.headers['referrer'] ?? null) as string | null,
      ipAddress: req.ip ?? req.socket.remoteAddress ?? null,
    };

    // MERGE NOTE: resolveShortCode's signature is widened here to accept this second
    // argument. Wherever it currently calls publishClickEvent(shortCode) internally
    // (fire-and-forget, per your existing Phase 3 design), that call needs these three
    // fields merged into its payload alongside shortCode/clickedAt. See
    // MERGE_NOTES_existing_files.ts for the exact snippet -- I don't have url.service.ts's
    // contents to make this edit directly.
    const resolved = await urlService.resolveShortCode(shortCode, clickContext);

    if (!resolved) {
      return res.status(404).json({ error: 'NotFound', message: 'Short URL not found or expired' });
    }

    res.setHeader('X-Cache', resolved.source === 'cache' ? 'HIT' : 'MISS');
    res.redirect(302, resolved.longUrl);
  } catch (err) {
    next(err);
  }
}