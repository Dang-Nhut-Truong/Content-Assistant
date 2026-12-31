import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env.js';
import { forbidden, unauthorized } from '../utils/http-error.js';
import { prisma } from '../lib/prisma.js';
import { runInWorkspace } from '../lib/workspace.js';

export const SESSION_COOKIE = 'fca_session';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** The account's workspace: it sees only that workspace's data */
  workspaceId: string;
  workspaceName?: string;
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
  return jwt.sign({ sub: user.id, email: user.email, name: user.name, role: user.role, ws: user.workspaceId }, env.JWT_SECRET, {
    expiresIn: Math.round(env.SESSION_TTL_HOURS * 3600),
  });
}

export function readSession(token: string | undefined): AuthUser | null {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload;
    return { id: String(payload.sub), email: payload.email, name: payload.name, role: payload.role, workspaceId: payload.ws ?? '' };
  } catch {
    return null;
  }
}

/** Requires a valid session cookie. Applied to every /api route except auth and health. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const user = readSession(req.cookies?.[SESSION_COOKIE]);
  if (!user) return next(unauthorized());
  // Sessions from before workspaces have none in the cookie: look it up
  if (!user.workspaceId) user.workspaceId = (await workspaceOf(user.id)) ?? '';
  if (!user.workspaceId) return next(unauthorized());
  req.user = user;
  // Everything this request does (and the work it starts) sees only this workspace
  runInWorkspace(user.workspaceId, () => next());
}

const workspaces = new Map<string, string>();
async function workspaceOf(userId: string) {
  if (!workspaces.has(userId)) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { workspaceId: true } });
    if (u) workspaces.set(userId, u.workspaceId);
  }
  return workspaces.get(userId);
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('You do not have permission for this action'));
    next();
  };
}
