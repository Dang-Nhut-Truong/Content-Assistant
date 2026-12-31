import bcrypt from 'bcryptjs';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../middleware/auth.js';
import { badRequest, unauthorized } from '../../utils/http-error.js';

const toAuthUser = (u: { id: string; email: string; name: string; role: AuthUser['role']; workspaceId: string; workspace?: { name: string } | null }): AuthUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  workspaceId: u.workspaceId,
  workspaceName: u.workspace?.name,
});

export async function login(email: string, password: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({ where: { email }, include: { workspace: { select: { name: true } } } });
  // Always run bcrypt to keep timing similar for unknown users
  const ok = await bcrypt.compare(password, user?.passwordHash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvali');
  if (!user || !ok || !user.isActive) throw unauthorized('Invalid username or password');
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return toAuthUser(user);
}

export async function getUser(id: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({ where: { id }, include: { workspace: { select: { name: true } } } });
  if (!user || !user.isActive) throw unauthorized();
  return toAuthUser(user);
}

export async function changePassword(id: string, current: string, next: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) throw badRequest('Current password is incorrect');
  await prisma.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(next, 12) } });
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
