import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { facebookPageRoot, isFacebookUrl } from '../../utils/url.js';
import { flowStatus } from '../video/flow-auto.service.js';
import type { FunctionDeclaration } from './gemini.js';

/**
 * What the Assistant can do. Reading tools run right away; acting tools (collect, videos, retry) only
 * PROPOSE: the app shows a card and nothing runs until the user clicks its button.
 */

export type AssistantAction =
  | { type: 'posts'; title: string; postIds: string[] }
  | { type: 'collect'; pageUrl: string; pageName: string | null; count: number; makeVideos: boolean; publishWordpress: boolean }
  | { type: 'makeVideos'; postIds: string[] }
  | { type: 'retryVideos'; videoIds: string[] };

export interface ToolResult {
  result: Record<string, unknown>;
  action?: AssistantAction;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
const num = (v: unknown, def: number, max: number) => Math.max(1, Math.min(max, Math.round(typeof v === 'number' && Number.isFinite(v) ? v : def)));
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))] : []);

/** "2026-12-21" → that whole day in this computer's time zone. */
function dayRange(day: string | undefined) {
  if (!day) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return undefined;
  const from = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const to = new Date(from.getTime() + 24 * 3600_000 - 1);
  return { gte: from, lte: to };
}

const localTime = (d: Date) => d.toLocaleString('sv-SE').slice(0, 16);

/** A refusal by Flow's content rules: making it again would be refused again. */
export const contentRefusal = (error: string | null) => /^Flow refused this image|blocked|vi phạm/i.test(error ?? '');

const S = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });

export const declarations: FunctionDeclaration[] = [
  {
    name: 'find_posts',
    description:
      'Find collected posts with filters. Returns how many match, their ids (up to limit, newest first unless order=oldest) and a short sample. Use it to pick posts, then show_posts to show them.',
    parameters: S({
      day: { type: 'string', description: 'Collected on this day, YYYY-MM-DD (local time)' },
      from_day: { type: 'string', description: 'Collected on or after this day, YYYY-MM-DD' },
      to_day: { type: 'string', description: 'Collected on or before this day, YYYY-MM-DD' },
      source: { type: 'string', description: 'Part of the source Page name or URL' },
      has_video: { type: 'boolean', description: 'true = has a ready video; false = no ready video' },
      video_failed: { type: 'boolean', description: 'true = no ready video and the last try failed' },
      video_queued: { type: 'boolean', description: 'true = a video is waiting or being made' },
      ai_image: { type: 'boolean', description: 'true = has an AI image (remade by Gemini or Flow, "ảnh AI" / "remade"); false = original images only' },
      image_queued: { type: 'boolean', description: 'true = an image is waiting in the Image queue to be remade' },
      wp_status: { type: 'string', enum: ['PUBLISHED', 'FAILED', 'QUEUED', 'PENDING', 'NONE'], description: 'WordPress article state' },
      has_article_link: { type: 'boolean' },
      search: { type: 'string', description: 'Words in the caption' },
      limit: { type: 'integer', description: 'How many ids to return (default 50, max 300)' },
      order: { type: 'string', enum: ['newest', 'oldest'] },
    }),
  },
  {
    name: 'get_stats',
    description: 'Numbers for one day (or all time when day is empty): posts collected, videos ready / failed / waiting, WordPress published / failed, and the Google Flow video run.',
    parameters: S({ day: { type: 'string', description: 'YYYY-MM-DD, empty = all time' } }),
  },
  {
    name: 'list_failed_videos',
    description: 'Posts whose video failed (and have no ready video): reason and whether a retry makes sense (content refusals by Flow would fail again).',
    parameters: S({ day: { type: 'string', description: 'Collected on this day, YYYY-MM-DD' }, limit: { type: 'integer' } }),
  },
  {
    name: 'list_sources',
    description: 'The Facebook Pages posts are collected from, with their number of posts.',
    parameters: S({}),
  },
  {
    name: 'list_collect_runs',
    description: 'The latest collection runs (Page, requested, collected, status).',
    parameters: S({ limit: { type: 'integer' } }),
  },
  {
    name: 'show_posts',
    description: 'Shows posts to the user as a list with a button to open them (selected) in Collected Posts. Use after find_posts when the user wants to see or pick posts.',
    parameters: S({ post_ids: { type: 'array', items: { type: 'string' } }, title: { type: 'string', description: 'Short title, in the user language' } }, ['post_ids']),
  },
  {
    name: 'propose_collect',
    description:
      'Prepares a collection run for the user to start (the Chrome extension collects from the Page). It does NOT start: the user clicks Start on the card. Give page_url, or source (name of a known source).',
    parameters: S(
      {
        page_url: { type: 'string', description: 'Facebook Page URL' },
        source: { type: 'string', description: 'Name (or part) of a known source' },
        count: { type: 'integer', description: 'How many posts (1-500)' },
        make_videos: { type: 'boolean', description: 'Also make a video on Google Flow for each post (uses Flow credits)' },
        publish_wordpress: { type: 'boolean', description: 'Publish the translated article on WordPress (default true)' },
      },
      ['count'],
    ),
  },
  {
    name: 'propose_make_videos',
    description: 'Prepares Google Flow videos for posts (about 4 Flow credits each). Does NOT start: the user confirms on the card. Posts with a ready or queued video, or without image, are left out.',
    parameters: S({ post_ids: { type: 'array', items: { type: 'string' } } }, ['post_ids']),
  },
  {
    name: 'propose_retry_videos',
    description: 'Prepares a retry of failed videos (video ids from list_failed_videos). Does NOT start: the user confirms on the card.',
    parameters: S({ video_ids: { type: 'array', items: { type: 'string' } } }, ['video_ids']),
  },
];

// ─── Implementations ──────────────────────────────────────────────────

async function findSourceIds(source: string) {
  const rows = await prisma.source.findMany({
    where: { OR: [{ name: { contains: source, mode: 'insensitive' } }, { url: { contains: source, mode: 'insensitive' } }] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

function videoState(videos: { status: string }[]) {
  const s = videos.map((v) => v.status);
  return s.includes('READY') ? 'ready' : s.includes('GENERATING') || s.includes('PENDING') ? 'queued' : s.includes('FAILED') ? 'failed' : 'none';
}

async function findPosts(a: Record<string, unknown>): Promise<ToolResult> {
  const and: Prisma.ContentPostWhereInput[] = [];
  const day = dayRange(str(a.day));
  if (day) and.push({ collectedAt: day });
  const from = dayRange(str(a.from_day));
  const to = dayRange(str(a.to_day));
  if (from || to) and.push({ collectedAt: { ...(from ? { gte: from.gte } : {}), ...(to ? { lte: to.lte } : {}) } });
  const source = str(a.source);
  if (source) and.push({ sourceId: { in: await findSourceIds(source) } });
  const hasVideo = bool(a.has_video);
  if (hasVideo === true) and.push({ videos: { some: { status: 'READY' } } });
  if (hasVideo === false) and.push({ videos: { none: { status: 'READY' } } });
  if (bool(a.video_failed) === true) and.push({ videos: { none: { status: { in: ['READY', 'PENDING', 'GENERATING'] } }, some: { status: 'FAILED' } } });
  if (bool(a.video_queued) === true) and.push({ videos: { some: { status: { in: ['PENDING', 'GENERATING'] } } } });
  const ai = bool(a.ai_image);
  if (ai === true) and.push({ images: { some: { remadeAt: { not: null } } } });
  if (ai === false) and.push({ images: { none: { remadeAt: { not: null } } } });
  if (bool(a.image_queued) === true) and.push({ images: { some: { geminiQueued: true } } });
  const wp = str(a.wp_status);
  if (wp) and.push(wp === 'NONE' ? { wpStatus: null } : { wpStatus: wp });
  const link = bool(a.has_article_link);
  if (link !== undefined) and.push(link ? { articleUrl: { not: null } } : { articleUrl: null });
  const search = str(a.search);
  if (search) and.push({ OR: [{ originalCaption: { contains: search, mode: 'insensitive' } }, { finalCaption: { contains: search, mode: 'insensitive' } }] });

  const where: Prisma.ContentPostWhereInput = { AND: and };
  const limit = num(a.limit, 50, 300);
  const [total, rows] = await Promise.all([
    prisma.contentPost.count({ where }),
    prisma.contentPost.findMany({
      where,
      orderBy: { collectedAt: str(a.order) === 'oldest' ? 'asc' : 'desc' },
      take: limit,
      select: {
        id: true,
        originalCaption: true,
        finalCaption: true,
        collectedAt: true,
        wpStatus: true,
        source: { select: { name: true } },
        videos: { select: { status: true } },
        images: { where: { remadeAt: { not: null } }, select: { id: true }, take: 1 },
      },
    }),
  ]);
  return {
    result: {
      total,
      returned: rows.length,
      post_ids: rows.map((r) => r.id),
      sample: rows.slice(0, 12).map((r) => ({
        id: r.id,
        caption: (r.finalCaption || r.originalCaption).slice(0, 70),
        source: r.source?.name ?? null,
        collected: localTime(r.collectedAt),
        video: videoState(r.videos),
        wordpress: r.wpStatus ?? 'none',
        ai_image: r.images.length > 0,
      })),
    },
  };
}

async function getStats(a: Record<string, unknown>): Promise<ToolResult> {
  const day = dayRange(str(a.day));
  const posts: Prisma.ContentPostWhereInput = day ? { collectedAt: day } : {};
  const [collected, withVideo, queued, failedOnly, wpPublished, wpFailed, wpWaiting, flow] = await Promise.all([
    prisma.contentPost.count({ where: posts }),
    prisma.contentPost.count({ where: { ...posts, videos: { some: { status: 'READY' } } } }),
    prisma.contentPost.count({ where: { ...posts, videos: { none: { status: 'READY' }, some: { status: { in: ['PENDING', 'GENERATING'] } } } } }),
    prisma.contentPost.count({ where: { ...posts, videos: { none: { status: { in: ['READY', 'PENDING', 'GENERATING'] } }, some: { status: 'FAILED' } } } }),
    prisma.contentPost.count({ where: { ...posts, wpStatus: 'PUBLISHED' } }),
    prisma.contentPost.count({ where: { ...posts, wpStatus: 'FAILED' } }),
    prisma.contentPost.count({ where: { ...posts, wpStatus: { in: ['QUEUED', 'PENDING'] } } }),
    flowStatus(),
  ]);
  return {
    result: {
      period: str(a.day) ?? 'all time',
      posts_collected: collected,
      posts_with_ready_video: withVideo,
      posts_video_waiting: queued,
      posts_video_failed: failedOnly,
      posts_without_video_try: collected - withVideo - queued - failedOnly,
      wordpress_published: wpPublished,
      wordpress_failed: wpFailed,
      wordpress_in_progress: wpWaiting,
      flow_run: flow.run ? { status: flow.run.status, step: flow.run.message, made: flow.run.made, failed: flow.run.failed } : null,
      flow_queue: { waiting: flow.pending, making: flow.generating },
    },
  };
}

async function listFailedVideos(a: Record<string, unknown>): Promise<ToolResult> {
  const day = dayRange(str(a.day));
  const rows = await prisma.generatedVideo.findMany({
    where: { status: 'FAILED', post: { ...(day ? { collectedAt: day } : {}), videos: { none: { status: { in: ['READY', 'PENDING', 'GENERATING'] } } } } },
    orderBy: { updatedAt: 'desc' },
    take: num(a.limit, 50, 200),
    select: { id: true, postId: true, error: true },
  });
  // One (latest) failure per post
  const seen = new Set<string>();
  const list = rows.filter((r) => !seen.has(r.postId) && seen.add(r.postId));
  return {
    result: {
      count: list.length,
      videos: list.map((r) => ({ video_id: r.id, post_id: r.postId, reason: (r.error ?? '').slice(0, 140), retry_makes_sense: !contentRefusal(r.error) })),
    },
  };
}

async function listSources(): Promise<ToolResult> {
  const rows = await prisma.source.findMany({ orderBy: { name: 'asc' }, select: { name: true, url: true, _count: { select: { posts: true } } } });
  return { result: { sources: rows.map((r) => ({ name: r.name, url: r.url, posts: r._count.posts })) } };
}

async function listRuns(a: Record<string, unknown>): Promise<ToolResult> {
  const rows = await prisma.collectJob.findMany({
    orderBy: { createdAt: 'desc' },
    take: num(a.limit, 5, 20),
    select: { pageUrl: true, requested: true, collected: true, status: true, makeVideos: true, createdAt: true, source: { select: { name: true } } },
  });
  return { result: { runs: rows.map((r) => ({ page: r.source?.name ?? r.pageUrl, requested: r.requested, collected: r.collected, status: r.status, make_videos: r.makeVideos, started: localTime(r.createdAt) })) } };
}

async function showPosts(a: Record<string, unknown>): Promise<ToolResult> {
  const wanted = ids(a.post_ids).slice(0, 300);
  const found = await prisma.contentPost.findMany({ where: { id: { in: wanted } }, select: { id: true } });
  const ok = new Set(found.map((f) => f.id));
  const postIds = wanted.filter((id) => ok.has(id));
  if (!postIds.length) return { result: { error: 'None of these post ids exist. Use find_posts first.' } };
  return { result: { shown: postIds.length }, action: { type: 'posts', title: str(a.title) ?? `${postIds.length} posts`, postIds } };
}

async function proposeCollect(a: Record<string, unknown>): Promise<ToolResult> {
  let pageUrl = str(a.page_url);
  let pageName: string | null = null;
  const source = str(a.source);
  if (!pageUrl && source) {
    const rows = await prisma.source.findMany({
      where: { OR: [{ name: { contains: source, mode: 'insensitive' } }, { url: { contains: source, mode: 'insensitive' } }] },
      select: { name: true, url: true },
      take: 5,
    });
    if (rows.length !== 1) return { result: { error: rows.length ? `Several sources match: ${rows.map((r) => r.name).join(', ')}. Ask which one.` : 'No source with that name. Ask for the Page URL.' } };
    pageUrl = rows[0].url;
    pageName = rows[0].name;
  }
  if (!pageUrl) return { result: { error: 'Which Facebook Page? Ask for its URL or a source name.' } };
  if (!isFacebookUrl(pageUrl)) return { result: { error: 'That is not a Facebook Page URL.' } };
  pageUrl = facebookPageRoot(pageUrl);
  if (!pageName) pageName = (await prisma.source.findFirst({ where: { url: pageUrl }, select: { name: true } }))?.name ?? null;
  const count = num(a.count, 10, 500);
  return {
    result: { proposed: true, note: 'Shown to the user as a card with a Start button. Nothing runs until they click it.' },
    action: { type: 'collect', pageUrl, pageName, count, makeVideos: bool(a.make_videos) ?? false, publishWordpress: bool(a.publish_wordpress) ?? true },
  };
}

async function proposeMakeVideos(a: Record<string, unknown>): Promise<ToolResult> {
  const wanted = ids(a.post_ids).slice(0, 300);
  const rows = await prisma.contentPost.findMany({
    where: { id: { in: wanted }, images: { some: {} }, videos: { none: { status: { in: ['READY', 'PENDING', 'GENERATING'] } } } },
    select: { id: true },
  });
  const postIds = rows.map((r) => r.id);
  if (!postIds.length) return { result: { error: 'None of these posts needs a video (they have one, one is queued, or no image).' } };
  return {
    result: { proposed: postIds.length, left_out: wanted.length - postIds.length, flow_credits_needed: postIds.length * 4, note: 'Shown as a card; nothing runs until the user confirms.' },
    action: { type: 'makeVideos', postIds },
  };
}

async function proposeRetry(a: Record<string, unknown>): Promise<ToolResult> {
  const wanted = ids(a.video_ids).slice(0, 300);
  const rows = await prisma.generatedVideo.findMany({ where: { id: { in: wanted }, status: 'FAILED' }, select: { id: true, error: true } });
  const videoIds = rows.map((r) => r.id);
  if (!videoIds.length) return { result: { error: 'None of these is a failed video. Use list_failed_videos for the ids.' } };
  return {
    result: { proposed: videoIds.length, content_refusals_included: rows.filter((r) => contentRefusal(r.error)).length, note: 'Shown as a card; nothing runs until the user confirms.' },
    action: { type: 'retryVideos', videoIds },
  };
}

const handlers: Record<string, (args: Record<string, unknown>) => Promise<ToolResult>> = {
  find_posts: findPosts,
  get_stats: getStats,
  list_failed_videos: listFailedVideos,
  list_sources: listSources,
  list_collect_runs: listRuns,
  show_posts: showPosts,
  propose_collect: proposeCollect,
  propose_make_videos: proposeMakeVideos,
  propose_retry_videos: proposeRetry,
};

export async function runTool(name: string, args: Record<string, unknown> | undefined): Promise<ToolResult> {
  const handler = handlers[name];
  if (!handler) return { result: { error: `Unknown tool ${name}` } };
  try {
    return await handler(args ?? {});
  } catch (err) {
    return { result: { error: (err as Error).message.slice(0, 400) } };
  }
}
