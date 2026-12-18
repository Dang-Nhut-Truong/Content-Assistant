import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isProd, env } from '../../config/env.js';
import { requireAuth, SESSION_COOKIE, signSession } from '../../middleware/auth.js';
import { body } from '../../middleware/validate.js';
import { changePasswordSchema, loginSchema } from './auth.schema.js';
import * as auth from './auth.service.js';

export const authRouter = Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: true, legacyHeaders: false });

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = body(req, loginSchema);
  const user = await auth.login(email, password);
  res.cookie(SESSION_COOKIE, signSession(user), {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProd,
    maxAge: env.SESSION_TTL_HOURS * 3600 * 1000,
    path: '/',
  });
  res.json({ user });
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: await auth.getUser(req.user!.id) });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = body(req, changePasswordSchema);
  await auth.changePassword(req.user!.id, currentPassword, newPassword);
  res.json({ ok: true });
});
