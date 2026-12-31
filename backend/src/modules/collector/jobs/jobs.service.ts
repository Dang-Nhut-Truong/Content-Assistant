import type { CollectJob } from '@prisma/client';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import { prisma } from '../../../lib/prisma.js';
import { notify, refresh } from '../../../lib/realtime.js';
import { deleteStoredFile } from '../../../lib/storage.js';
import { badRequest, HttpError, notFound } from '../../../utils/http-error.js';
import { facebookPageRoot, facebookPageSlug, normalizeUrl } from '../../../utils/url.js';
import { translateCaption } from '../../translation/translation.service.js';
import { logHistory } from '../../workflow/workflow.service.js';
import { createPost } from '../posts.service.js';
import { DUPLICATE_MESSAGES, findDuplicate } from '../duplicates.js';
import { checkLink } from '../../../utils/link-check.js';
import { extractArticle } from '../../articles/article-extractor.js';
import { imageHash } from '../../../lib/dedupe.js';
import { autoPublishPost, prepareArticle } from '../../wordpress/wordpress.service.js';
import { defaultPrompt, queueVideos, startRunForCollect } from '../../video/flow-auto.service.js';
import { ticket, withPostSlot } from '../../../lib/post-queue.js';
import type { createJobSchema, extFinishSchema, extMarkSchema, extPostSchema, extTranslatedSchema } from './jobs.schema.js';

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
    (await prisma.source.findFirst({ where: { url: rootUrl } })) ??
    (await prisma.source.create({ data: { url: rootUrl, name: slug } }));

  if (input.wpSiteId && !(await prisma.wordPressSite.findUnique({ where: { id: input.wpSiteId } }))) throw badRequest('The chosen WordPress site no longer exists');

  if (input.makeVideos) await defaultPrompt(); // needs the Flow video prompt (Settings)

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
      makeVideos: input.makeVideos,
      geminiQueue: input.geminiQueue,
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

/** Removes every finished run from the list (running ones stay). Collected posts are kept. */
export async function clearJobs() {
  const { count } = await prisma.collectJob.deleteMany({ where: { status: { notIn: [...ACTIVE] } } });
  return { deleted: count };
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
  const source = job.sourceId ? await prisma.source.findUnique({ where: { id: job.sourceId } }) : null;
  if (pageName && source && source.name === pageSlug(source.url)) {
    // Replace the URL slug placeholder with the Page's real name
    await prisma.source.update({ where: { id: source.id }, data: { name: pageName.slice(0, 200) } });
  }
  const now = new Date();
  await prisma.collectJob.update({
    where: { id: job.id },
    data: { status: 'RUNNING', startedAt: job.startedAt ?? now, lastSeenAt: now, message: 'Reading the Page…' },
  });
  return {
    count: job.requested - job.collected,
    requireArticle: job.requireArticle,
    // 'browser': the extension translates with Chrome's built-in translator and sends the result
    translator: job.translator,
    sourceLanguage: job.language,
    targetLanguage: job.targetLanguage,
    translateCaptions: job.autoTranslate,
    publish: Boolean(job.wpSiteId),
    // Make videos on Google Flow alongside: a video run tied to this collection (null = none)
    video: job.makeVideos ? await startRunForCollect(job.id, job.createdById ?? undefined) : null,
    // Where the last photo walk on this Page got to: new photos first, then on from the mark
    walk: source?.walkHead
      ? { head: source.walkHead, tail: source.walkTail, tailUrl: source.walkTailUrl, done: source.walkDone }
      : null,
  };
}

/** Moves the Page's photo-walk marks (see Source.walkHead / walkTail / walkDone). */
export async function extMark(job: CollectJob, input: z.infer<typeof extMarkSchema>) {
  if (!job.sourceId) return { ok: false };
  await prisma.source.update({
    where: { id: job.sourceId },
    data: {
      ...(input.head ? { walkHead: input.head } : {}),
      ...(input.tail ? { walkTail: input.tail, walkTailUrl: input.tailUrl ?? null } : {}),
      ...(input.done !== undefined ? { walkDone: input.done } : {}),
      walkAt: new Date(),
    },
  });
  await prisma.collectJob.update({ where: { id: job.id }, data: { lastSeenAt: new Date() } });
  return { ok: true };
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
  if (job.geminiQueue) {
    await prisma.contentImage.updateMany({ where: { postId: post.id }, data: { geminiQueued: true } });
  }
  if (job.makeVideos) {
    await queueVideos([post.id], { userId: job.createdById ?? undefined }).catch((err) => console.warn('[collect] could not queue the video', post.id, err));
  }
  refresh('posts', 'collect-jobs', ...(job.makeVideos ? (['flow'] as const) : []), ...(job.geminiQueue ? (['gemini-queue'] as const) : []));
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
    if (!link.ok) {
      dead.push(`${new URL(url).hostname}: ${link.reason}`);
      continue;
    }
    // A news link is needed: the page must really hold an article (not a shop or a login page)
    if (job.requireArticle) {
      const text = await articleText(url);
      if (!text.ok) {
        dead.push(`${new URL(url).hostname}: ${text.reason}`);
        continue;
      }
    }
    return { skip: false as const, duplicate: false, articleUrl: url };
  }
  // Links are optional for this run: keep the post, without the dead link
  if (!job.requireArticle) return { skip: false as const, duplicate: false, articleUrl: null, deadLinks: dead };
  return skip('dead_link', `Skipped a post with no usable news article (${dead.join('; ')})`.slice(0, 500));
}

/** Whether a link opens a page with article text (the same test as publishing on WordPress). */
async function articleText(url: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const article = await extractArticle(url, true);
    if (!article.content || article.wordCount < 30) return { ok: false, reason: 'no article text' };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: (err as Error).message.slice(0, 120) || 'could not read the article' };
  }
}

/** The extension looked at a post and left it out (e.g. no article link in its comments). */
export async function extSkip(job: CollectJob, reason: 'no_article' | 'empty') {
  const message = reason === 'no_article' ? 'Skipped a post with no news article link in its comments' : 'Skipped a post with no caption or images';
  await bump(job, { skipped: { increment: 1 } }, message);
  return { status: 'skipped' as const, reason };
}

export async function extFinish(job: CollectJob, error?: string, walk?: z.infer<typeof extFinishSchema>['walk'], note?: string) {
  const fresh = await prisma.collectJob.findUniqueOrThrow({ where: { id: job.id } });
  const status = error ? 'FAILED' : 'DONE';
  let message = error ?? `Collected ${fresh.collected} of ${fresh.requested} post(s)`;
  if (!error && walk?.upToDate) {
    message += fresh.collected
      ? ' - all new photos taken; the older photos were already gone through.'
      : ' - no new photos since the last run (all older photos were already gone through).';
  } else if (!error && walk && walk.reachedEnd) {
    const parts = [`${walk.known} already collected`];
    if (walk.noArticle) parts.push(`${walk.noArticle} without an article link`);
    message += ` - went through all ${walk.photos} photo(s) of the Page (${parts.join(', ')}). No more new posts.`;
  } else if (!error && walk) {
    message += ` - looked at ${walk.photos} photo(s) of the Page (${walk.known} already collected)${walk.resumed ? ', went on from where the last run stopped' : ''}`;
  } else if (!error && fresh.collected < fresh.requested) {
    message += ` - the Page did not show more new posts${fresh.skipped ? ` (${fresh.skipped} skipped)` : ''}`;
  }
  if (note) message += ` - ${note}`;
  await prisma.collectJob.update({ where: { id: job.id }, data: { status, message, finishedAt: new Date(), lastSeenAt: new Date() } });
  await logHistory({
    entityType: 'collect_job',
    entityId: job.id,
    action: error ? 'auto_collect_failed' : 'auto_collect_finished',
    message,
    userId: job.createdById,
  });
  await notifyFinished(fresh, error, walk);
  return getJob(job.id);
}

/** Tells the open app pages how the run ended; says clearly when the Page has no new posts left. */
async function notifyFinished(job: CollectJob, error: string | undefined, walk: z.infer<typeof extFinishSchema>['walk'] | undefined) {
  const page = job.sourceId ? (await prisma.source.findUnique({ where: { id: job.sourceId }, select: { name: true } }))?.name : null;
  const name = page ?? job.pageUrl;
  refresh('collect-jobs', 'posts');
  if (error) {
    notify({ level: 'error', title: `Collect failed: ${name}`, message: error.slice(0, 300), link: '/posts/new' });
    return;
  }
  const outOfPosts = job.collected < job.requested && Boolean(walk?.reachedEnd || walk?.upToDate || !walk);
  if (outOfPosts) {
    const seen = walk?.photos ? ` It went through all ${walk.photos} photo(s): ${walk.known} already collected${walk.noArticle ? `, ${walk.noArticle} without an article link` : ''}.` : '';
    notify({
      level: 'warning',
      title: job.collected ? `${name}: only ${job.collected} of ${job.requested} new post(s)` : `${name} has no new posts to collect`,
      message: `The Page has no more new posts right now.${seen} Try again after it posts more, or collect from another Page.`,
      link: '/posts/new',
    });
    return;
  }
  notify({ level: 'success', title: `Collect finished: ${name}`, message: `Collected ${job.collected} of ${job.requested} post(s).`, link: '/posts' });
}

async function bump(job: CollectJob, data: { skipped: { increment: number } }, message: string) {
  await prisma.collectJob.update({ where: { id: job.id }, data: { ...data, lastSeenAt: new Date(), message } });
}

// ─── Translation: Chrome's built-in translator, in the extension ─────────

/**
 * Marks a collected post as waiting: right after uploading it the extension translates its caption
 * and article with Chrome's translator (see extArticle / extTranslated), then the article is published.
 */
function queuePost(_job: CollectJob, postId: string, todo: { caption: boolean; article: boolean }) {
  if (!todo.caption && !todo.article) return;
  void prisma.contentPost
    .update({ where: { id: postId }, data: { ...(todo.caption ? { captionStatus: 'PENDING' } : {}), ...(todo.article ? { wpStatus: 'QUEUED', wpError: null } : {}) } })
    .catch(() => undefined);
}

function assertJobPost(job: CollectJob, postId: string) {
  if (!job.postIds.includes(postId)) throw badRequest('This post does not belong to the run');
}

/** The article of a post collected by this run, as plain text, for the extension to translate. */
export async function extArticle(job: CollectJob, postId: string) {
  assertJobPost(job, postId);
  await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PENDING', wpError: null } });
  try {
    return await prepareArticle(postId);
  } catch (err) {
    const message = (err as Error).message.slice(0, 1000);
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'FAILED', wpError: message } });
    await logHistory({ postId, entityType: 'wordpress', action: 'wordpress_failed', message: `WordPress publishing failed: ${message}`, success: false, userId: job.createdById ?? undefined });
    return { error: message };
  }
}

/**
 * The extension's translations of a post: the caption is saved as a draft translation, the article
 * is published on the run's WordPress site (TRANSLATE_CONCURRENCY posts at a time, see post-queue).
 */
export async function extTranslated(job: CollectJob, input: z.infer<typeof extTranslatedSchema>) {
  const { postId } = input;
  assertJobPost(job, postId);
  await prisma.collectJob.update({ where: { id: job.id }, data: { lastSeenAt: new Date() } });
  if (input.caption) {
    await translateCaption(postId, { engine: 'browser', text: input.caption, sourceLanguage: job.language, targetLanguage: job.targetLanguage }, job.createdById ?? undefined).catch((err) =>
      console.warn(`[collector] saving the browser caption failed for ${postId}:`, (err as Error).message),
    );
  } else if (input.captionError) {
    await prisma.contentPost.updateMany({ where: { id: postId, captionStatus: 'PENDING' }, data: { captionStatus: 'NONE' } });
  }
  if (input.articleError) {
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'FAILED', wpError: input.articleError.slice(0, 1000) } });
  } else if (input.article && job.wpSiteId) {
    const t = ticket(postId);
    void withPostSlot(
      () => autoPublishPost(postId, job.wpSiteId!, { userId: job.createdById, ticket: t, translated: input.article! }),
      t,
    ).catch(() => undefined);
  }
  return { ok: true };
}

