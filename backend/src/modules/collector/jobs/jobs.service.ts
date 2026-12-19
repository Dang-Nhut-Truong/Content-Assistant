import type { CollectJob } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import { prisma } from '../../../lib/prisma.js';
import { deleteStoredFile } from '../../../lib/storage.js';
import { badRequest, HttpError, notFound } from '../../../utils/http-error.js';
import { facebookPageRoot, facebookPageSlug, normalizeUrl } from '../../../utils/url.js';
import { aiStatus } from '../../ai/ai.service.js';
import { deeplConfigured } from '../../translation/deepl.service.js';
import { translateCaption, type CaptionEngine } from '../../translation/translation.service.js';
import { logHistory } from '../../workflow/workflow.service.js';
import { createPost } from '../posts.service.js';
import { DUPLICATE_MESSAGES, findDuplicate } from '../duplicates.js';
import { checkLink } from '../../../utils/link-check.js';
import { imageHash } from '../../../lib/dedupe.js';
import { autoPublishPost } from '../../wordpress/wordpress.service.js';
import { withPostSlot } from '../../../lib/post-queue.js';
import type { createJobSchema, extFinishSchema, extPostSchema } from './jobs.schema.js';

/** A running job whose extension has been silent this long is considered dead. */
const STALE_AFTER_MS = 10 * 60_000;
/** A job the extension never picked up (not installed, tab closed, …). */
const NEVER_STARTED_AFTER_MS = 2 * 60_000;
const ACTIVE = ['PENDING', 'RUNNING'] as const;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const pageSlug = facebookPageSlug;

function publicJob(job: CollectJob & { source?: { id: string; name: string } | null }) {
  const { tokenHash: _omit, ...rest } = job;
  return rest;
}

/** Adds each collected post's WordPress state, so the run shows the new article links. */
async function withPublishing<T extends { postIds: string[]; wpSiteId: string | null }>(jobs: T[]) {
  const ids = jobs.filter((j) => j.wpSiteId).flatMap((j) => j.postIds);
  const posts = ids.length
    ? await prisma.contentPost.findMany({ where: { id: { in: ids } }, select: { id: true, wpStatus: true, wpLink: true, wpError: true, articleUrl: true } })
    : [];
  const byId = new Map(posts.map((p) => [p.id, p]));
  return jobs.map((j) => ({
    ...j,
    published: j.wpSiteId ? j.postIds.map((id) => byId.get(id)).filter((p): p is (typeof posts)[number] => Boolean(p)) : [],
  }));
}

/** Marks jobs whose extension stopped reporting as FAILED, so the UI never spins forever. */
async function expireStaleJobs() {
  const now = Date.now();
  await prisma.collectJob.updateMany({
    where: { status: 'PENDING', createdAt: { lt: new Date(now - NEVER_STARTED_AFTER_MS) } },
    data: { status: 'FAILED', message: 'The Chrome extension never started this run. Check that it is installed, then try again.', finishedAt: new Date() },
  });
  await prisma.collectJob.updateMany({
    where: { status: 'RUNNING', lastSeenAt: { lt: new Date(now - STALE_AFTER_MS) } },
    data: {
      status: 'FAILED',
      message: 'The browser extension stopped responding. Collected posts were kept; start a new run for the rest.',
      finishedAt: new Date(),
    },
  });
}

// ─── App side (session auth) ─────────────────────────────────

export async function createJob(input: z.infer<typeof createJobSchema>, userId?: string) {
  // The Page URL is the root of the profile: drop /posts, /photos etc. if the user pasted a sub-page,
  // but keep ?id= of profile.php links (without it Facebook opens the user's own profile)
  let rootUrl: string;
  try {
    rootUrl = facebookPageRoot(input.pageUrl);
  } catch (err) {
    throw badRequest((err as Error).message);
  }
  const slug = pageSlug(rootUrl);

  const source =
    (await prisma.source.findUnique({ where: { url: rootUrl } })) ??
    (await prisma.source.create({ data: { url: rootUrl, name: slug } }));

  if (input.wpSiteId && !(await prisma.wordPressSite.findUnique({ where: { id: input.wpSiteId } }))) throw badRequest('The chosen WordPress site no longer exists');

  const token = randomBytes(32).toString('base64url');
  const job = await prisma.collectJob.create({
    data: {
      sourceId: source.id,
      pageUrl: rootUrl,
      requested: input.count,
      autoTranslate: input.autoTranslate,
      language: input.language,
      targetLanguage: input.targetLanguage,
      translator: input.translator,
      requireArticle: input.requireArticle,
      wpSiteId: input.wpSiteId || null,
      tokenHash: hashToken(token),
      createdById: userId ?? null,
    },
    include: { source: { select: { id: true, name: true } } },
  });
  return { job: publicJob(job), token };
}

export async function listJobs() {
  await expireStaleJobs();
  const jobs = await prisma.collectJob.findMany({
    orderBy: { createdAt: 'desc' },
    take: 10,
    include: { source: { select: { id: true, name: true } } },
  });
  return withPublishing(jobs.map(publicJob));
}

export async function getJob(id: string) {
  await expireStaleJobs();
  const job = await prisma.collectJob.findUnique({ where: { id }, include: { source: { select: { id: true, name: true } } } });
  if (!job) throw notFound('Collection run');
  return (await withPublishing([publicJob(job)]))[0];
}

export async function cancelJob(id: string) {
  const job = await prisma.collectJob.findUnique({ where: { id } });
  if (!job) throw notFound('Collection run');
  if (!ACTIVE.includes(job.status as (typeof ACTIVE)[number])) return getJob(id);
  await prisma.collectJob.update({
    where: { id },
    data: { status: 'CANCELLED', message: 'Stopped by user', finishedAt: new Date() },
  });
  return getJob(id);
}

/** Removes a finished run from the list (its collected posts are kept). */
export async function deleteJob(id: string) {
  const job = await prisma.collectJob.findUnique({ where: { id } });
  if (!job) throw notFound('Collection run');
  if (ACTIVE.includes(job.status as (typeof ACTIVE)[number])) throw new HttpError(409, 'Stop the run before removing it', undefined, 'JOB_ACTIVE');
  await prisma.collectJob.delete({ where: { id } });
}

// ─── Extension side (job token auth) ─────────────────────────

/** Checks the one-off job token sent by the extension. Throws 401/409 when it may not continue. */
export async function authorizeExtension(jobId: string, token: string | undefined) {
  const job = await prisma.collectJob.findUnique({ where: { id: jobId } });
  const expected = job ? Buffer.from(job.tokenHash, 'hex') : Buffer.alloc(32);
  const given = Buffer.from(hashToken(token ?? ''), 'hex');
  if (!job || !token || !timingSafeEqual(expected, given)) {
    throw new HttpError(401, 'Invalid collection token', undefined, 'INVALID_JOB_TOKEN');
  }
  if (!ACTIVE.includes(job.status as (typeof ACTIVE)[number])) {
    throw new HttpError(409, job.status === 'CANCELLED' ? 'Collection was stopped in the app' : 'Collection run already ended', {
      status: job.status,
    }, 'JOB_NOT_ACTIVE');
  }
  return job;
}

export async function extStart(job: CollectJob, pageName?: string) {
  if (pageName && job.sourceId) {
    // Replace the URL slug placeholder with the Page's real name
    const source = await prisma.source.findUnique({ where: { id: job.sourceId } });
    if (source && source.name === pageSlug(source.url)) {
      await prisma.source.update({ where: { id: source.id }, data: { name: pageName.slice(0, 200) } });
    }
  }
  const now = new Date();
  await prisma.collectJob.update({
    where: { id: job.id },
    data: { status: 'RUNNING', startedAt: job.startedAt ?? now, lastSeenAt: now, message: 'Reading the Page…' },
  });
  return { count: job.requested - job.collected, requireArticle: job.requireArticle };
}

/** Returns the URLs that have not been collected before, in the order given. */
export async function extFilter(job: CollectJob, urls: string[]) {
  const normalized = urls.map((u) => {
    try {
      return { raw: u, norm: normalizeUrl(u) };
    } catch {
      return null;
    }
  });
  const valid = normalized.filter((n): n is { raw: string; norm: string } => !!n);
  const existing = await prisma.contentPost.findMany({
    where: { postUrl: { in: valid.map((v) => v.norm) } },
    select: { postUrl: true },
  });
  const known = new Set(existing.map((e) => e.postUrl));
  const seen = new Set<string>();
  const fresh = valid.filter((v) => !known.has(v.norm) && !seen.has(v.norm) && seen.add(v.norm)).map((v) => v.raw);
  await prisma.collectJob.update({ where: { id: job.id }, data: { lastSeenAt: new Date() } });
  return { fresh, known: valid.length - fresh.length };
}

export async function extAddPost(job: CollectJob, input: z.infer<typeof extPostSchema>, files: Express.Multer.File[]) {
  const cleanup = () => Promise.all(files.map((f) => deleteStoredFile(f.path).catch(() => undefined)));
  if (!input.caption && files.length === 0) {
    await cleanup();
    await bump(job, { skipped: { increment: 1 } }, 'Skipped a post with no caption or images');
    return { status: 'skipped' as const, reason: 'empty' };
  }

  const postUrl = normalizeUrl(input.postUrl);
  // Collected before? Same post, same article link, same caption or the same picture
  const imageHashes = await Promise.all(files.map((f) => imageHash(f.path)));
  const duplicate = await findDuplicate({ postUrl, articleUrl: input.articleUrl, caption: input.caption, imageHashes });
  if (duplicate) {
    await cleanup();
    await bump(job, { skipped: { increment: 1 } }, DUPLICATE_MESSAGES[duplicate.reason]);
    return { status: 'skipped' as const, reason: 'duplicate', duplicateOf: duplicate.reason, postId: duplicate.postId };
  }

  const post = await createPost(
    {
      sourceId: job.sourceId,
      postUrl,
      originalCaption: input.caption,
      originalLanguage: job.language,
      articleUrl: input.articleUrl ?? null,
      collectedAt: new Date(),
      notes: null,
      collectionMethod: 'extension',
    },
    files,
    job.createdById ?? undefined,
  );

  const collected = job.collected + 1;
  const done = collected >= job.requested;
  await prisma.collectJob.update({
    where: { id: job.id },
    data: {
      collected: { increment: 1 },
      postIds: { push: post.id },
      lastSeenAt: new Date(),
      message: `Collected ${collected} of ${job.requested}`,
    },
  });

  queuePost(job, post.id, { caption: Boolean(job.autoTranslate && input.caption), article: Boolean(job.wpSiteId && input.articleUrl) });
  return { status: 'created' as const, postId: post.id, done };
}

/**
 * Early check before the extension downloads the images:
 * 1. same post or same caption as one collected before → skip;
 * 2. among the article links found (in order), the first one that is not already collected and
 *    still opens a page is kept; when every link is dead the post is skipped.
 */
export async function extCheck(
  job: CollectJob,
  input: { postUrl: string; caption?: string | null; articleUrl?: string | null; articleUrls?: string[] },
) {
  const skip = async (reason: string, message: string, postId?: string) => {
    await bump(job, { skipped: { increment: 1 } }, message);
    return { skip: true as const, duplicate: reason === 'duplicate', reason, message, postId };
  };

  const same = await findDuplicate({ postUrl: input.postUrl, caption: input.caption });
  if (same) return skip('duplicate', DUPLICATE_MESSAGES[same.reason], same.postId);

  const candidates = [...new Set([...(input.articleUrls ?? []), ...(input.articleUrl ? [input.articleUrl] : [])])].slice(0, 5);
  if (!candidates.length) return { skip: false as const, duplicate: false, articleUrl: null };

  const dead: string[] = [];
  for (const url of candidates) {
    const dup = await findDuplicate({ articleUrl: url });
    if (dup) return skip('duplicate', DUPLICATE_MESSAGES.article, dup.postId);
    const link = await checkLink(url);
    if (link.ok) return { skip: false as const, duplicate: false, articleUrl: url };
    dead.push(`${new URL(url).hostname}: ${link.reason}`);
  }
  // Links are optional for this run: keep the post, without the dead link
  if (!job.requireArticle) return { skip: false as const, duplicate: false, articleUrl: null, deadLinks: dead };
  return skip('dead_link', `Skipped a post whose article link does not open (${dead.join('; ')})`.slice(0, 500));
}

/** The extension looked at a post and left it out (e.g. no article link in its comments). */
export async function extSkip(job: CollectJob, reason: 'no_article' | 'empty') {
  const message = reason === 'no_article' ? 'Skipped a post with no news article link in its comments' : 'Skipped a post with no caption or images';
  await bump(job, { skipped: { increment: 1 } }, message);
  return { status: 'skipped' as const, reason };
}

export async function extFinish(job: CollectJob, error?: string, walk?: z.infer<typeof extFinishSchema>['walk']) {
  const fresh = await prisma.collectJob.findUniqueOrThrow({ where: { id: job.id } });
  const status = error ? 'FAILED' : 'DONE';
  let message = error ?? `Collected ${fresh.collected} of ${fresh.requested} post(s)`;
  if (!error && walk && walk.reachedEnd) {
    const parts = [`${walk.known} already collected`];
    if (walk.noArticle) parts.push(`${walk.noArticle} without an article link`);
    message += ` - went through all ${walk.photos} photo(s) of the Page (${parts.join(', ')}). No more new posts.`;
  } else if (!error && walk) {
    message += ` - looked at ${walk.photos} photo(s) of the Page (${walk.known} already collected)`;
  } else if (!error && fresh.collected < fresh.requested) {
    message += ` - the Page did not show more new posts${fresh.skipped ? ` (${fresh.skipped} skipped)` : ''}`;
  }
  await prisma.collectJob.update({ where: { id: job.id }, data: { status, message, finishedAt: new Date(), lastSeenAt: new Date() } });
  await logHistory({
    entityType: 'collect_job',
    entityId: job.id,
    action: error ? 'auto_collect_failed' : 'auto_collect_finished',
    message,
    userId: job.createdById,
  });
  return getJob(job.id);
}

async function bump(job: CollectJob, data: { skipped: { increment: number } }, message: string) {
  await prisma.collectJob.update({ where: { id: job.id }, data: { ...data, lastSeenAt: new Date(), message } });
}

// ─── Background translation ──────────────────────────────────

/** Engines that ran out of quota during a run: the rest of that run's captions are left for manual translation. */
const exhausted = new Map<string, CaptionEngine>();

const RATE_LIMIT_WAIT_MS = 60_000;
/** Errors of a slow or briefly broken AI service, worth one more try after a pause. */
const TRANSIENT_CODES = new Set(['AI_TIMEOUT', 'AI_PROVIDER_ERROR']);
const TRANSIENT_WAIT_MS = 30_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Translates captions in the background as soon as each post arrives, several at a time, so the
 * extension never waits on the AI. Uses the translator chosen for the run; when it is not
 * configured the post simply waits for translation.
 */
function captionEngineReady(engine: CaptionEngine) {
  return (
    engine === 'deepl'
      ? deeplConfigured()
      : engine === 'ai'
        ? aiStatus().configured
        : aiStatus().available.some((p) => p.id === engine && p.configured)
  );
}

/**
 * Queues one collected post: its caption translation and its article (read → translate → publish on
 * WordPress) run together once the post's turn comes, TRANSLATE_CONCURRENCY posts at a time (see post-queue), in order.
 */
function queuePost(job: CollectJob, postId: string, todo: { caption: boolean; article: boolean }) {
  const engine = job.translator as CaptionEngine;
  const caption = todo.caption && captionEngineReady(engine);
  if (!caption && !todo.article) return;
  // Marked right away, so opening the post does not start a second translation, and the lists show "waiting"
  void prisma.contentPost
    .update({ where: { id: postId }, data: { ...(caption ? { captionStatus: 'PENDING' } : {}), ...(todo.article ? { wpStatus: 'QUEUED', wpError: null } : {}) } })
    .catch(() => undefined);
  void withPostSlot(() =>
    Promise.allSettled([
      caption ? translateQueuedCaption(job.id, postId, job.language, job.targetLanguage, engine, job.createdById) : Promise.resolve(),
      todo.article
        ? autoPublishPost(postId, job.wpSiteId!, { engine: job.translator, targetLanguage: job.targetLanguage, sourceLanguage: job.language, userId: job.createdById })
        : Promise.resolve(),
    ]),
  ).catch((err) => console.warn('[collector] post queue error:', (err as Error).message));
}

async function translateQueuedCaption(jobId: string, postId: string, language: string, targetLanguage: string, engine: CaptionEngine, userId: string | null) {
  {
    if (exhausted.get(jobId) === engine) {
      await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus: 'NONE' } }).catch(() => undefined);
      await noteTranslationIssue(jobId, null, 1);
      return;
    }
    const attempt = () => translateCaption(postId, { sourceLanguage: language, targetLanguage, engine }, userId ?? undefined);
    try {
      try {
        await attempt();
      } catch (first) {
        // Many captions at once can hit a per-minute limit: wait for it to clear and try once more
        // before treating the engine as out of quota for the rest of the run
        // A slow/stuck AI service (time-out, 5xx): wait a little and try again
        if (first instanceof HttpError && TRANSIENT_CODES.has(first.code ?? '')) {
          await sleep(TRANSIENT_WAIT_MS);
          await attempt();
          return;
        }
        if (!(first instanceof HttpError && first.code === 'AI_QUOTA') || exhausted.get(jobId) === engine) throw first;
        await sleep(RATE_LIMIT_WAIT_MS);
        if (exhausted.get(jobId) === engine) throw first;
        await attempt();
      }
    } catch (err) {
      console.warn(`[collector] auto-translation failed for ${postId}:`, (err as Error).message);
      if (err instanceof HttpError && err.code === 'AI_QUOTA') {
        exhausted.set(jobId, engine);
        await noteTranslationIssue(jobId, (err as Error).message, 1);
      }
    }
  }
}

/** Serialises updates of a run's translation note (translations finish in parallel). */
let noteChain: Promise<unknown> = Promise.resolve();

/** Records on the run that captions were left untranslated because the engine is out of quota. */
function noteTranslationIssue(jobId: string, reason: string | null, untranslated: number) {
  const next = noteChain.then(() => writeTranslationIssue(jobId, reason, untranslated));
  noteChain = next.catch(() => undefined);
  return next;
}

async function writeTranslationIssue(jobId: string, reason: string | null, untranslated: number) {
  const job = await prisma.collectJob.findUnique({ where: { id: jobId }, select: { translationIssue: true } });
  if (!job) return;
  const prev = job.translationIssue?.match(/^(\d+) caption/);
  const count = (prev ? Number(prev[1]) : 0) + untranslated;
  const why = reason ?? job.translationIssue?.replace(/^\d+ caption\(s\) not translated: /, '') ?? 'the translation engine is out of quota';
  await prisma.collectJob.update({
    where: { id: jobId },
    data: { translationIssue: `${count} caption(s) not translated: ${why}` },
  });
}
