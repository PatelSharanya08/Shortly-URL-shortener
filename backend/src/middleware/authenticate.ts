import { Request, Response, NextFunction } from 'express';
import { createHash } from 'crypto';
import { verifyAccessToken } from '../config/jwt';
import { pool } from '../config/db';

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return res.status(401).json({ message: 'Bearer token required' });
  try {
    const payload = verifyAccessToken(token);
    req.userId = payload.userId;
    res.locals.tokenExpiry = payload.exp;
  } catch {
    return res.status(401).json({ message: 'Invalid or expired access token' });
  }
  res.locals.tokenHash = createHash('sha256').update(token).digest('hex');
  const revoked = await pool.query('SELECT 1 FROM revoked_access_tokens WHERE token_hash=$1', [
    res.locals.tokenHash,
  ]);
  if (revoked.rowCount) return res.status(401).json({ message: 'Access token has been revoked' });
  next();
}
