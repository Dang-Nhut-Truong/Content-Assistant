import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { readSession, SESSION_COOKIE } from '../middleware/auth.js';
import { prisma } from './prisma.js';
import { currentWorkspace } from './workspace.js';

/**
 * Real-time messages to the open app pages (socket.io): notices (shown as toasts and in the bell) and
 * "refresh" hints so lists update at once. Only logged-in pages connect (same session cookie as the API).
 */

export type NoticeLevel = 'info' | 'success' | 'warning' | 'error';

export interface Notice {
  id: string;
  level: NoticeLevel;
  title: string;
  message?: string;
  /** In-app page to open, e.g. /posts/abc */
  link?: string;
  /** Only in the bell, no toast (frequent, minor events). */
  silent?: boolean;
  at: string;
}

/** What changed, so pages refetch: posts, collect-jobs, flow, wordpress. */
export type RefreshKey = 'posts' | 'collect-jobs' | 'flow' | 'wordpress' | 'facebook' | 'gemini-queue';

const ROOM = 'app';
/** Each workspace has its own room: an account only hears about its own data. */
const roomOf = (ws: string | undefined) => (ws ? `ws:${ws}` : ROOM);
const KEEP = 50;
let io: Server | null = null;
const recent: (Notice & { ws?: string })[] = [];

function cookieValue(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function initRealtime(server: HttpServer) {
  io = new Server(server, {
    path: '/socket.io',
    cors: { origin: env.CORS_ORIGINS.split(',').map((o) => o.trim()), credentials: true },
    serveClient: false,
  });
  io.use(async (socket, next) => {
    const user = readSession(cookieValue(socket.handshake.headers.cookie, SESSION_COOKIE));
    if (!user) return next(new Error('unauthorized'));
    if (!user.workspaceId) user.workspaceId = (await prisma.user.findUnique({ where: { id: user.id }, select: { workspaceId: true } }))?.workspaceId ?? '';
    socket.data.user = user;
    next();
  });
  io.on('connection', (socket) => {
    void socket.join(ROOM);
    if (socket.data.user?.workspaceId) void socket.join(roomOf(socket.data.user.workspaceId));
  });
  return io;
}

export function notify(input: Omit<Notice, 'id' | 'at'>) {
  const notice: Notice = { ...input, id: randomUUID(), at: new Date().toISOString() };
  const ws = currentWorkspace();
  recent.unshift({ ...notice, ws });
  recent.length = Math.min(recent.length, KEEP * 4);
  io?.to(roomOf(ws)).emit('notice', notice);
  return notice;
}

export function refresh(...keys: RefreshKey[]) {
  io?.to(roomOf(currentWorkspace())).emit('refresh', keys);
}

/** The latest notices (newest first), for the bell when a page opens. */
export function recentNotices() {
  const ws = currentWorkspace();
  return recent.filter((n) => !n.ws || !ws || n.ws === ws).slice(0, KEEP).map(({ ws: _ws, ...n }) => n);
}
