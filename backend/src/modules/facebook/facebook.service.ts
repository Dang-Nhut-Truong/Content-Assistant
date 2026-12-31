import { env } from '../../config/env.js';
import { requireWorkspace } from '../../lib/workspace.js';
import { prisma } from '../../lib/prisma.js';
import { refresh } from '../../lib/realtime.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { logHistory } from '../workflow/workflow.service.js';
import { publishedArticle } from '../wordpress/wordpress.service.js';

/**
 * Facebook posts are scheduled by hand in Meta Business Suite's bulk tools: the Chrome/Edge
 * extension fills them (photos, videos, captions, times) and the user checks and presses "Post".
 * The app keeps the user's Pages, plans free posting times per Page and remembers the times taken.
 */

/** Facebook schedules between 10 minutes and 30 days ahead; keep a margin on both ends. */
export const MIN_LEAD_MINUTES = 15;
export const MAX_LEAD_DAYS = 29;
/** Posting times are given in Vietnam time (UTC+7, no daylight saving). */
const TZ_OFFSET_HOURS = 7;

function parseSlots(raw: string): { h: number; m: number }[] {
  return raw
    .split(',')
    .map((s) => /^(\d{1,2}):(\d{2})$/.exec(s.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ h: Number(m[1]), m: Number(m[2]) }))
    .filter((t) => t.h < 24 && t.m < 60)
    .sort((a, b) => a.h * 60 + a.m - (b.h * 60 + b.m));
}

type Kind = 'photo' | 'video';
const slotKey = (kind: Kind) => `facebook.slots.${kind}`;

/** The daily posting times of a kind: as saved in the app, else the .env defaults. */
async function slots(kind: Kind) {
  const saved = await prisma.appSetting.findFirst({ where: { key: slotKey(kind) } });
  return parseSlots(saved?.value ?? (kind === 'video' ? env.FB_VIDEO_SLOTS : env.FB_PHOTO_SLOTS));
}
const fmtSlot = (t: { h: number; m: number }) => `${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')}`;

export async function status() {
  return { photoSlots: (await slots('photo')).map(fmtSlot), videoSlots: (await slots('video')).map(fmtSlot), minLeadMinutes: MIN_LEAD_MINUTES, maxLeadDays: MAX_LEAD_DAYS };
}

/** The WordPress link tagged by kind: ?utm_source=im for photo posts, ?utm_source=re for reels (videos). */
export function taggedLink(link: string, kind: Kind): string {
  const base = link.trim().replace(/([?&])utm_source=[^&#]*&?/g, '$1').replace(/[?&]$/, '');
  return `${base}${base.includes('?') ? '&' : '?'}utm_source=${kind === 'video' ? 're' : 'im'}`;
}

/** The comment under the post: the tagged WordPress link, opened through Facebook's link page (l.facebook.com/l.php?u=…). */
export function commentText(link: string, kind: Kind = 'photo'): string {
  return `https://l.facebook.com/l.php?u=${taggedLink(link, kind)}`;
}

/** Saves the daily posting times of a kind (HH:MM, Vietnam time). */
export async function saveSlots(input: { kind: Kind; slots: string[] }) {
  const value = [...new Set(parseSlots(input.slots.join(',')).map(fmtSlot))].join(',');
  if (!value) throw badRequest('Give at least one time (HH:MM)');
  await prisma.appSetting.upsert({ where: { workspaceId_key: { workspaceId: requireWorkspace(), key: slotKey(input.kind) } }, create: { key: slotKey(input.kind), value }, update: { value } });
  refresh('facebook');
  return status();
}

// ── Pages ──────────────────────────────────────────────────────────────────────────────────────

export const listPages = () => prisma.facebookPage.findMany({ orderBy: [{ account: 'asc' }, { name: 'asc' }] });

export async function createPage(input: { name: string; assetId: string; account?: string | null }) {
  if (await prisma.facebookPage.findFirst({ where: { assetId: input.assetId } })) throw conflict('This Page is already in the list');
  const page = await prisma.facebookPage.create({ data: { name: input.name, assetId: input.assetId, account: input.account || null } });
  refresh('facebook');
  return page;
}

export async function updatePage(id: string, input: { name?: string; assetId?: string; account?: string | null }) {
  await findPage(id);
  const page = await prisma.facebookPage.update({ where: { id }, data: { ...input, ...(input.account !== undefined ? { account: input.account || null } : {}) } });
  refresh('facebook');
  return page;
}

export async function deletePage(id: string) {
  await findPage(id);
  await prisma.facebookPage.delete({ where: { id } });
  refresh('facebook');
  return { ok: true };
}

async function findPage(id: string) {
  const page = await prisma.facebookPage.findUnique({ where: { id } });
  if (!page) throw notFound('Facebook Page');
  return page;
}

// ── Planning ───────────────────────────────────────────────────────────────────────────────────

/** The Finnish caption of a post: the final one, else the newest usable translation. */
async function captionOf(postId: string): Promise<string | null> {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, select: { finalCaption: true } });
  if (post?.finalCaption?.trim()) return post.finalCaption.trim();
  const t = await prisma.translation.findFirst({
    where: { postId, kind: 'CAPTION', status: { notIn: ['FAILED', 'REJECTED'] } },
    orderBy: { version: 'desc' },
    select: { editedText: true, translatedText: true },
  });
  const text = (t?.editedText ?? t?.translatedText ?? '').trim();
  return text || null;
}

/** Times already taken on this Page by posts scheduled from the app (a slot holds one post). */
async function takenTimes(pageId: string): Promise<Set<number>> {
  const rows = await prisma.facebookSchedule.findMany({ where: { pageId, scheduledAt: { gt: new Date() } }, select: { scheduledAt: true } });
  return new Set(rows.map((r) => r.scheduledAt.getTime()));
}

/** The next free posting time from tomorrow on (marked as taken), or null within Facebook's window. */
function nextSlot(times: { h: number; m: number }[], taken: Set<number>): Date | null {
  if (!times.length) return null;
  const earliest = Date.now() + MIN_LEAD_MINUTES * 60_000;
  const latest = Date.now() + MAX_LEAD_DAYS * 86_400_000;
  // Today's date in Vietnam time
  const local = new Date(Date.now() + TZ_OFFSET_HOURS * 3_600_000);
  // Suggestions start tomorrow (Vietnam time): a batch fills the next day's times first
  for (let day = 1; day <= MAX_LEAD_DAYS; day++) {
    for (const t of times) {
      const at = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + day, t.h - TZ_OFFSET_HOURS, t.m);
      if (at < earliest || taken.has(at)) continue;
      if (at > latest) return null;
      taken.add(at);
      return new Date(at);
    }
  }
  return null;
}

/** What to post for one post: caption, comment and the file (first image, or the finished video). */
async function material(postId: string, kind: Kind) {
  const post = await prisma.contentPost.findUnique({
    where: { id: postId },
    include: { images: { orderBy: { position: 'asc' }, take: 1, select: { storagePath: true, mimeType: true } } },
  });
  if (!post) throw notFound('Post');
  const caption = await captionOf(postId);
  const article = await publishedArticle(postId).catch(() => null);
  const link = article?.link ?? post.wpLink ?? null;
  let media: { path: string; mime: string } | null = null;
  if (kind === 'video') {
    const video = await prisma.generatedVideo.findFirst({
      where: { postId, status: 'READY', storagePath: { not: null } },
      orderBy: [{ isSelected: 'desc' }, { completedAt: 'desc' }],
      select: { storagePath: true, mimeType: true },
    });
    if (video?.storagePath) media = { path: video.storagePath, mime: video.mimeType || 'video/mp4' };
  } else if (post.images[0]) {
    media = { path: post.images[0].storagePath, mime: post.images[0].mimeType };
  }
  return { caption, link, comment: link ? commentText(link, kind) : null, media };
}

/**
 * The bulk plan for one Page: each post with its caption, file and the next free posting time of
 * that Page. Posts without a caption or file, or already scheduled on that Page, are skipped.
 */
export async function plan(input: { pageId: string; postIds: string[]; kind: Kind }) {
  const page = await findPage(input.pageId);
  const taken = await takenTimes(page.id);
  const times = await slots(input.kind);
  const rows = [];
  for (const postId of [...new Set(input.postIds)]) {
    const already = await prisma.facebookSchedule.findFirst({ where: { postId, pageId: page.id, scheduledAt: { gt: new Date() } }, select: { scheduledAt: true } });
    if (already) {
      rows.push({ postId, skip: `already scheduled on this Page for ${already.scheduledAt.toISOString()}` });
      continue;
    }
    const m = await material(postId, input.kind);
    if (!m.caption) rows.push({ postId, skip: 'no Finnish caption yet' });
    else if (!m.media) rows.push({ postId, skip: input.kind === 'video' ? 'no finished video' : 'no image' });
    else {
      const at = nextSlot(times, taken);
      rows.push(at ? { postId, ...m, at } : { postId, skip: `no free posting time in the next ${MAX_LEAD_DAYS} days` });
    }
  }
  return { page, kind: input.kind, rows };
}

/** Remembers the posts the user scheduled in Business Suite (their times are then taken). */
export async function markScheduled(input: { pageId: string; kind: Kind; items: { postId: string; scheduledAt: Date }[] }, userId?: string) {
  const page = await findPage(input.pageId);
  const created = [];
  for (const item of input.items) {
    if (Number.isNaN(item.scheduledAt.getTime())) throw badRequest('Invalid date and time');
    const m = await material(item.postId, input.kind);
    const row = await prisma.facebookSchedule.create({
      data: { postId: item.postId, pageId: page.id, kind: input.kind, scheduledAt: item.scheduledAt, message: m.caption ?? '', link: m.link, createdById: userId ?? null },
    });
    created.push(row);
    await logHistory({
      postId: item.postId,
      entityType: 'facebook',
      entityId: row.id,
      action: 'facebook_scheduled',
      message: `Scheduled a ${input.kind} post on ${page.name} (Meta Business Suite) for ${item.scheduledAt.toISOString()}`,
      metadata: { pageId: page.id, kind: input.kind, scheduledAt: item.scheduledAt.toISOString() },
      userId,
    }).catch(() => undefined);
  }
  refresh('facebook', 'posts');
  return { created: created.length };
}

export async function removeSchedule(id: string) {
  const row = await prisma.facebookSchedule.findUnique({ where: { id }, select: { id: true } });
  if (!row) throw notFound('Facebook schedule');
  await prisma.facebookSchedule.delete({ where: { id } });
  refresh('facebook');
  return { ok: true };
}

export async function listSchedules(q: { postId?: string }) {
  return prisma.facebookSchedule.findMany({
    where: q.postId ? { postId: q.postId } : { scheduledAt: { gt: new Date(Date.now() - 3 * 86_400_000) } },
    orderBy: { scheduledAt: q.postId ? 'desc' : 'asc' },
    take: 100,
    select: { id: true, postId: true, kind: true, scheduledAt: true, link: true, createdAt: true, page: { select: { id: true, name: true } }, post: { select: { finalCaption: true, originalCaption: true } } },
  });
}

/**
 * Posts ready for Facebook: published on WordPress, with an image; newest first. Each says which
 * Pages already have it scheduled and whether a finished video exists.
 */
export async function candidates(q: { kind: Kind; take: number }) {
  const posts = await prisma.contentPost.findMany({
    where: q.kind === 'video' ? { videos: { some: { status: 'READY', storagePath: { not: null } } } } : { wpStatus: 'PUBLISHED', images: { some: {} } },
    orderBy: { collectedAt: 'desc' },
    take: q.take,
    select: {
      id: true,
      originalCaption: true,
      finalCaption: true,
      wpLink: true,
      collectedAt: true,
      images: { orderBy: { position: 'asc' }, take: 1, select: { storagePath: true } },
      videos: { where: { status: 'READY', storagePath: { not: null } }, take: 1, select: { id: true } },
      facebookSchedules: { select: { pageId: true, kind: true } },
    },
  });
  return posts.map((p) => ({
    id: p.id,
    caption: (p.finalCaption || p.originalCaption).slice(0, 160),
    wpLink: p.wpLink,
    collectedAt: p.collectedAt,
    image: p.images[0]?.storagePath ?? null,
    hasVideo: p.videos.length > 0,
    scheduled: p.facebookSchedules.filter((s) => s.pageId).map((s) => ({ pageId: s.pageId!, kind: s.kind })),
  }));
}
