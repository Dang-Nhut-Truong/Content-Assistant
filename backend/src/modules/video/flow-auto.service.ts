import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { postLanguages } from '../collector/post-language.js';
import { videoPromptFor } from '../settings/video-prompt.js';
import { readFile } from 'node:fs/promises';
import { prisma } from '../../lib/prisma.js';
import { notify, refresh } from '../../lib/realtime.js';
import { deleteStoredFile, publicMediaUrl } from '../../lib/storage.js';
import { badRequest, HttpError, notFound } from '../../utils/http-error.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';
import { uploadVideo } from './video.service.js';

/** A post's caption, short, to name it in notices. */
async function postLabel(postId: string) {
  const p = await prisma.contentPost.findUnique({ where: { id: postId }, select: { finalCaption: true, originalCaption: true } });
  return (p?.finalCaption || p?.originalCaption || '').replace(/\s+/g, ' ').slice(0, 90);
}

/**
 * Videos made automatically on Google Flow by the Chrome extension, in the user's own logged-in
 * Flow account. The app queues videos (status PENDING, auto = true); the extension starts a
 * VideoRun with a one-off token, takes the queued videos one by one, makes each on Flow and
 * uploads the result. It never logs in and never switches accounts: when Flow runs out of
 * credits it ends the run, the user logs in to another account and starts the run again.
 */

export const STOPPED_VIDEO = 'Stopped by you. Click Retry to make it again.';
/** A run whose extension has not called for this long is considered gone. */
const STALE_AFTER_MS = 12 * 60_000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export async function defaultPrompt() {
  const t = await prisma.promptTemplate.findFirst({ orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }] });
  if (!t) throw new HttpError(400, 'Add your Flow video prompt in Settings first', undefined, 'NO_VIDEO_PROMPT');
  return t;
}

/** Queues one video per post (from its first image, or the chosen one for a single post). */
export async function queueVideos(postIds: string[], opts: { imageId?: string | null; userId?: string; again?: boolean } = {}) {
  const template = await defaultPrompt();
  let queued = 0;
  const skipped: { postId: string; reason: string }[] = [];
  for (const postId of postIds) {
    const post = await prisma.contentPost.findUnique({
      where: { id: postId },
      select: { id: true, images: { select: { id: true }, orderBy: { position: 'asc' } } },
    });
    if (!post) {
      skipped.push({ postId, reason: 'Post not found' });
      continue;
    }
    const imageId = opts.imageId && postIds.length === 1 ? opts.imageId : post.images[0]?.id;
    if (!imageId || !post.images.some((i) => i.id === imageId)) {
      skipped.push({ postId, reason: 'The post has no image' });
      continue;
    }
    const busy = await prisma.generatedVideo.count({ where: { postId, auto: true, status: { in: ['PENDING', 'GENERATING'] } } });
    if (busy) {
      skipped.push({ postId, reason: 'A video is already being made' });
      continue;
    }
    // Several posts at once: skip the ones that already have a video (one post: make another on purpose)
    if (!opts.again && (await prisma.generatedVideo.count({ where: { postId, status: 'READY' } }))) {
      skipped.push({ postId, reason: 'Already has a video' });
      continue;
    }
    const video = await prisma.generatedVideo.create({
      data: { postId, imageId, templateId: template.id, prompt: template.prompt, status: 'PENDING', auto: true, tool: 'google-flow' },
    });
    await logHistory({ postId, entityType: 'video', entityId: video.id, action: 'video_queued', message: 'Video queued for Google Flow', userId: opts.userId });
    queued++;
  }
  if (queued) await prisma.promptTemplate.update({ where: { id: template.id }, data: { usageCount: { increment: queued } } });
  return { queued, skipped };
}

/** Puts a failed or stopped video back in the queue. */
export async function retryVideo(id: string, userId?: string) {
  const video = await prisma.generatedVideo.findUnique({ where: { id } });
  if (!video) throw notFound('Video');
  if (video.status !== 'FAILED') throw badRequest('Only a failed video can be made again');
  const template = await defaultPrompt();
  await prisma.generatedVideo.update({
    where: { id },
    data: { status: 'PENDING', auto: true, error: null, runId: null, prompt: template.prompt, templateId: template.id, startedAt: null },
  });
  await logHistory({ postId: video.postId, entityType: 'video', entityId: id, action: 'video_queued', message: 'Video queued again for Google Flow', userId });
}

/** Stops queued / in-progress videos ('all' = every one). */
export async function stopVideos(ids: string[] | 'all') {
  const where = { auto: true, status: { in: ['PENDING' as const, 'GENERATING' as const] }, ...(ids === 'all' ? {} : { id: { in: ids } }) };
  const { count } = await prisma.generatedVideo.updateMany({ where, data: { status: 'FAILED', error: STOPPED_VIDEO } });
  return { stopped: count };
}

async function expireStaleRuns() {
  const stale = await prisma.videoRun.findMany({
    where: { status: 'RUNNING', OR: [{ lastSeenAt: { lt: new Date(Date.now() - STALE_AFTER_MS) } }, { lastSeenAt: null, createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS) } }] },
    select: { id: true },
  });
  for (const r of stale) {
    await closeRun(r.id, 'FAILED', 'The Chrome extension stopped responding (tab closed or extension reloaded). Start again to continue.');
    refresh('flow');
    notify({ level: 'warning', title: 'Google Flow stopped', message: 'The Chrome extension stopped responding (tab closed or extension reloaded). Click Start again to continue.' });
  }
}

/** Ends a run; the video it was making goes back to the queue. */
async function closeRun(id: string, status: 'DONE' | 'FAILED' | 'STOPPED', message: string | null) {
  // Keeps flowUrl: the video may still finish in that Flow project, and the next try looks there first
  await prisma.generatedVideo.updateMany({ where: { runId: id, status: 'GENERATING' }, data: { status: 'PENDING', runId: null, startedAt: null } });
  await prisma.videoRun.update({ where: { id }, data: { status, message, finishedAt: new Date() } });
}

const publicRun = <T extends { tokenHash: string }>(run: T) => {
  const { tokenHash: _omit, ...rest } = run;
  return rest;
};

/** The latest run and what is left in the queue, for the app. */
export async function flowStatus() {
  await expireStaleRuns();
  const [run, pending, generating, collecting] = await Promise.all([
    prisma.videoRun.findFirst({ orderBy: { createdAt: 'desc' } }),
    prisma.generatedVideo.count({ where: { auto: true, status: 'PENDING' } }),
    prisma.generatedVideo.count({ where: { auto: true, status: 'GENERATING' } }),
    // A collection that makes videos is going: a run can be (re)started to keep up with it
    prisma.collectJob.count({ where: { makeVideos: true, status: { in: ['PENDING', 'RUNNING'] } } }),
  ]);
  return { run: run ? publicRun(run) : null, pending, generating, collecting: collecting > 0 };
}

/** Starts a run for the extension, or reports the one already running. */
export async function startRun(userId?: string) {
  await expireStaleRuns();
  const active = await prisma.videoRun.findFirst({ where: { status: 'RUNNING' } });
  if (active) return { run: publicRun(active), token: null, alreadyRunning: true };
  // A collection that makes videos may still be going (e.g. after switching Flow account): keep up with it
  const collecting = await prisma.collectJob.findFirst({ where: { makeVideos: true, status: { in: ['PENDING', 'RUNNING'] } }, orderBy: { createdAt: 'desc' }, select: { id: true } });
  const pending = await prisma.generatedVideo.count({ where: { auto: true, status: 'PENDING' } });
  if (!pending && !collecting) throw badRequest('No video is waiting to be made');
  const token = randomBytes(32).toString('base64url');
  const run = await prisma.videoRun.create({ data: { tokenHash: hashToken(token), createdById: userId ?? null, collectJobId: collecting?.id ?? null, lastSeenAt: new Date() } });
  return { run: publicRun(run), token, alreadyRunning: false };
}

/**
 * A run that starts with a collection ("also make videos"): it waits for the posts the collection
 * adds. null when another run is already going (it takes the new videos too).
 */
export async function startRunForCollect(collectJobId: string, userId?: string) {
  await expireStaleRuns();
  if (await prisma.videoRun.findFirst({ where: { status: 'RUNNING' } })) return null;
  const token = randomBytes(32).toString('base64url');
  const run = await prisma.videoRun.create({ data: { tokenHash: hashToken(token), createdById: userId ?? null, collectJobId, lastSeenAt: new Date() } });
  return { runId: run.id, token };
}

export async function stopRun(id: string) {
  const run = await prisma.videoRun.findUnique({ where: { id } });
  if (!run) throw notFound('Video run');
  if (run.status === 'RUNNING') await closeRun(id, 'STOPPED', 'Stopped by you. Videos still waiting stay in the queue.');
  refresh('flow');
  return flowStatus();
}

// ─── Extension side (run token) ──────────────────────────────

export async function authorizeRun(id: string, token: string | undefined) {
  const run = await prisma.videoRun.findUnique({ where: { id } });
  const expected = Buffer.from(run?.tokenHash ?? '', 'hex');
  const given = Buffer.from(token ? hashToken(token) : '', 'hex');
  if (!run || !token || expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new HttpError(401, 'Invalid video run token', undefined, 'INVALID_RUN_TOKEN');
  }
  if (run.status !== 'RUNNING') throw new HttpError(409, run.message || 'The video run has ended', { status: run.status }, 'RUN_NOT_ACTIVE');
  await prisma.videoRun.update({ where: { id }, data: { lastSeenAt: new Date() } });
  return run;
}

/** Hands the extension the next queued video: its prompt and image. */
export async function extNext(run: { id: string; collectJobId: string | null }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const next = await prisma.generatedVideo.findFirst({
      where: { auto: true, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      include: { image: true },
    });
    if (!next) {
      // Tied to a collection that is still going: more posts (and videos) may come
      if (run.collectJobId) {
        const job = await prisma.collectJob.findUnique({ where: { id: run.collectJobId }, select: { status: true } });
        if (job && (job.status === 'PENDING' || job.status === 'RUNNING')) return { done: false as const, wait: true as const };
      }
      return { done: true as const };
    }
    const claimed = await prisma.generatedVideo.updateMany({
      where: { id: next.id, status: 'PENDING' },
      data: { status: 'GENERATING', runId: run.id, startedAt: new Date(), error: null },
    });
    if (!claimed.count) continue; // taken meanwhile: try the next one
    if (!next.image) {
      await prisma.generatedVideo.update({ where: { id: next.id }, data: { status: 'FAILED', error: 'The image of this video was deleted' } });
      continue;
    }
    await recomputeStatus(next.postId).catch(() => undefined);
    // The country in the prompt follows the language the post is translated into
    const prompt = videoPromptFor(next.prompt, await postLanguage(next.postId, run.collectJobId));
    if (prompt !== next.prompt) await prisma.generatedVideo.update({ where: { id: next.id }, data: { prompt } });
    const ext = next.image.mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
    return {
      done: false as const,
      videoId: next.id,
      postId: next.postId,
      prompt,
      /** The Flow project of an earlier try: the extension looks for the video there first. */
      flowUrl: next.flowUrl ?? null,
      image: { url: publicMediaUrl(next.image.storagePath), name: `fca-${next.id}.${ext}`, mimeType: next.image.mimeType },
    };
  }
  return { done: true as const };
}

/** The language the post is translated into: the running collection's target if it brought the post, else see postLanguages. */
async function postLanguage(postId: string, collectJobId: string | null) {
  const known = await prisma.translation.count({ where: { postId } });
  if (!known && collectJobId) {
    const job = await prisma.collectJob.findUnique({ where: { id: collectJobId }, select: { targetLanguage: true } });
    if (job) return job.targetLanguage;
  }
  return (await postLanguages([postId])).get(postId) ?? 'fi';
}

/** What the extension is doing right now (shown in the app while the run goes). */
export async function extStep(run: { id: string }, step?: string) {
  if (step) await prisma.videoRun.update({ where: { id: run.id }, data: { message: step } });
  return { ok: true };
}

/** The Flow project this post's video is being made in. */
export async function extFlowUrl(run: { id: string }, videoId: string, url: string) {
  await runVideo(run, videoId);
  await prisma.generatedVideo.update({ where: { id: videoId }, data: { flowUrl: url } });
  return { ok: true };
}

async function runVideo(run: { id: string }, videoId: string) {
  const video = await prisma.generatedVideo.findUnique({ where: { id: videoId } });
  if (!video || video.runId !== run.id) throw new HttpError(409, 'This video is no longer part of the run (stopped or deleted)', undefined, 'VIDEO_NOT_IN_RUN');
  return video;
}

// Videos are saved one at a time: two copies of the same file arriving together (two Flow workers)
// must not both pass the "already saved for another post" check
let savingVideo: Promise<unknown> = Promise.resolve();
export function extVideoFile(run: { id: string }, videoId: string, file: Express.Multer.File | undefined) {
  const mine = savingVideo.then(() => saveVideoFile(run, videoId, file));
  savingVideo = mine.catch(() => undefined);
  return mine;
}

async function saveVideoFile(run: { id: string }, videoId: string, file: Express.Multer.File | undefined) {
  let current: Awaited<ReturnType<typeof runVideo>>;
  try {
    current = await runVideo(run, videoId);
  } catch (err) {
    if (file) await deleteStoredFile(file.path).catch(() => undefined);
    throw err;
  }
  if (!file) throw badRequest('No video file received');
  // The same file as a video already saved = Flow's page showed an older video: never attach it twice
  const fileHash = createHash('sha256').update(await readFile(file.path)).digest('hex');
  const same = await prisma.generatedVideo.findFirst({ where: { fileHash, NOT: { id: videoId } }, select: { postId: true } });
  if (same) {
    await deleteStoredFile(file.path).catch(() => undefined);
    await prisma.generatedVideo.update({
      where: { id: videoId },
      data: { status: 'FAILED', error: 'Flow gave back a video already saved for another post (not this one). Click Retry to make it again.' },
    });
    await prisma.videoRun.update({ where: { id: run.id }, data: { failed: { increment: 1 } } });
    refresh('flow', 'posts');
    notify({ level: 'warning', title: 'Video not saved (same as another post)', message: 'Flow gave back a video already saved for another post. Click Retry on this post.', link: `/posts/${current.postId}` });
    return { ok: false, duplicate: true };
  }
  const video = await uploadVideo(file, { notes: 'Made automatically on Google Flow' }, videoId);
  await prisma.generatedVideo.update({ where: { id: videoId }, data: { fileHash } });
  await clearQueueOf(video.postId, videoId);
  await prisma.videoRun.update({ where: { id: run.id }, data: { made: { increment: 1 } } });
  refresh('flow', 'posts');
  notify({ level: 'success', title: 'Video ready', message: await postLabel(video.postId), link: `/posts/${video.postId}` });
  return { ok: true, videoId: video.id };
}

/**
 * The post now has its video: its other queued or failed Flow tries (no file) leave the queue, so the
 * post no longer shows "Waiting…" while other posts' videos are being made.
 */
async function clearQueueOf(postId: string, keepId: string) {
  const { count } = await prisma.generatedVideo.deleteMany({
    where: { postId, auto: true, storagePath: null, status: { in: ['PENDING', 'FAILED'] }, NOT: { id: keepId } },
  });
  if (count) await recomputeStatus(postId).catch(() => undefined);
}

/** Flow refused or failed the video. requeue = not the video's fault (e.g. out of credits). */
export async function extVideoFailed(run: { id: string }, videoId: string, input: { error: string; requeue?: boolean; keepFlow?: boolean }) {
  const video = await runVideo(run, videoId);
  if (input.requeue) {
    // Requeued (e.g. out of credits): no video was made in that Flow project
    await prisma.generatedVideo.update({ where: { id: videoId }, data: { status: 'PENDING', runId: null, startedAt: null, ...(input.keepFlow ? {} : { flowUrl: null }) } });
  } else {
    await prisma.generatedVideo.update({ where: { id: videoId }, data: { status: 'FAILED', error: input.error.slice(0, 1900) } });
    await prisma.videoRun.update({ where: { id: run.id }, data: { failed: { increment: 1 } } });
    await logHistory({ postId: video.postId, entityType: 'video', entityId: videoId, action: 'video_failed', message: `Google Flow: ${input.error.slice(0, 300)}` });
    notify({ level: 'warning', title: /refused/i.test(input.error) ? 'Flow refused an image (skipped)' : 'Video failed', message: input.error.slice(0, 240), link: `/posts/${video.postId}` });
  }
  await recomputeStatus(video.postId).catch(() => undefined);
  return { ok: true };
}

export async function extFinish(run: { id: string; made: number; failed: number }, input: { error?: string | null }) {
  const fresh = await prisma.videoRun.findUniqueOrThrow({ where: { id: run.id } });
  const summary = `Made ${fresh.made} video(s)${fresh.failed ? `, ${fresh.failed} failed` : ''}.`;
  await closeRun(run.id, input.error ? 'FAILED' : 'DONE', input.error ? `${input.error} ${summary}` : summary);
  refresh('flow', 'posts');
  notify(
    input.error
      ? { level: /credits/i.test(input.error) ? 'warning' : 'error', title: /credits/i.test(input.error) ? 'Google Flow: out of credits' : 'Google Flow stopped', message: `${input.error} ${summary}`.slice(0, 400) }
      : { level: 'success', title: 'Google Flow: videos done', message: summary },
  );
  return { ok: true };
}

