import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env.js';
import { forbidden, unauthorized } from '../utils/http-error.js';

export const SESSION_COOKIE = 'fca_session';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signSession(user: AuthUser): string {
  return jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role }, env.JWT_SECRET, {
    expiresIn: Math.round(env.SESSION_TTL_HOURS * 3600),
  });
}

export function readSession(token: string | undefined): AuthUser | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    return { id: String(payload.sub), email: payload.email, name: payload.name, role: payload.role };
  } catch {
    return null;
  }
}

/** Requires a valid session cookie. Applied to every /api route except auth and health. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const user = readSession(req.cookies?.[SESSION_COOKIE]);
  if (!user) return next(unauthorized());
  req.user = user;
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('You do not have permission for this action'));
    next();
  };
}
