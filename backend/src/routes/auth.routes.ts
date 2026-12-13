import { Router } from 'express';
import { authController } from '../controllers/auth.controller';

import { z } from 'zod';
import { pool } from '../config/db';
import { authenticate } from '../middleware/authenticate';
import { validateBody } from '../middleware/validate';
const login = z.object({ email: z.email(), password: z.string().min(1).max(512) });
const router = Router();

router.post(
  '/register',
  validateBody(
    login.extend({ name: z.string().trim().min(1).max(120), password: z.string().min(8).max(512) }),
  ),
  authController.register,
);
router.post('/login', validateBody(login), authController.login);

router.get('/me', authenticate, async (req, res) => {
  const result = await pool.query('SELECT id,name,email,created_at FROM users WHERE id=$1', [
    req.userId,
  ]);
  res.json(result.rows[0]);
});
router.post('/logout', authenticate, async (_req, res) => {
  await pool.query(
    'INSERT INTO revoked_access_tokens VALUES($1,to_timestamp($2)) ON CONFLICT DO NOTHING',
    [res.locals.tokenHash, res.locals.tokenExpiry],
  );
  await pool.query('DELETE FROM revoked_access_tokens WHERE expires_at<=now()');
  res.sendStatus(204);
});
export default router;
