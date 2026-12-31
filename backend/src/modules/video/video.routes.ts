import { Router, type Request } from 'express';
import { runInWorkspace } from '../../lib/workspace.js';
import { env } from '../../config/env.js';
import { videoUpload } from '../../middleware/upload.js';
import { body, idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import { safeName } from '../../lib/storage.js';
import * as templates from './prompt-templates.service.js';
import { createJobSchema, extFlowUrlSchema, extRunFinishSchema, extRunStepSchema, extVideoFailedSchema, queueVideosSchema, stopVideosSchema, templateSchema, updateTemplateSchema, updateVideoSchema, uploadFieldsSchema, videoQueueSchema } from './video.schema.js';
import * as service from './video.service.js';
import * as flow from './flow-auto.service.js';
import { deleteStoredFile } from '../../lib/storage.js';

export const promptTemplatesRouter = Router();
export const videosRouter = Router();

// ─── Prompt templates ────────────────────────────────────────
promptTemplatesRouter.get('/', async (_req, res) => res.json(await templates.listTemplates()));
promptTemplatesRouter.post('/', async (req, res) => {
  res.status(201).json(await templates.createTemplate(body(req, templateSchema), req.user?.id));
});
promptTemplatesRouter.patch('/:id', async (req, res) => {
  res.json(await templates.updateTemplate(idParam(req), body(req, updateTemplateSchema), req.user?.id));
});
promptTemplatesRouter.delete('/:id', async (req, res) => {
  await templates.deleteTemplate(idParam(req), req.user?.id);
  res.status(204).end();
});

// ─── Videos (Google Flow assisted) ───────────────────────────
videosRouter.get('/config', (_req, res) => res.json({ googleFlowUrl: env.GOOGLE_FLOW_URL, maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB }));

videosRouter.get('/queue', async (req, res) => {
  const q = query(req, videoQueueSchema);
  const { items, total } = await service.videoQueue({ filter: q.filter, search: q.search, ...paginate(q.page, q.pageSize) });
  res.json(pageResult(items, total, q.page, q.pageSize));
});

videosRouter.post('/jobs', async (req, res) => {
  res.status(201).json(await service.createJob(body(req, createJobSchema), req.user?.id));
});

/** Upload a video without a prior job (multipart: video + postId ...) */
videosRouter.post('/upload', videoUpload.single('video'), async (req, res) => {
  res.status(201).json(await service.uploadVideo(req.file, body(req, uploadFieldsSchema), undefined, req.user?.id));
});

// ─── Automatic videos on Google Flow (the Chrome extension makes them) ───
/** Queue a video for each post (its first image, or imageId for a single post). */
videosRouter.post('/auto', async (req, res) => {
  const input = body(req, queueVideosSchema);
  res.status(201).json(await flow.queueVideos(input.postIds, { imageId: input.imageId, again: input.again, userId: req.user?.id }));
});
/** Latest extension run and how many videos are waiting. */
videosRouter.get('/auto/status', async (_req, res) => res.json(await flow.flowStatus()));
/** Start a run: returns a one-off token for the extension (or the run already going). */
videosRouter.post('/auto/runs', async (req, res) => res.status(201).json(await flow.startRun(req.user?.id)));
videosRouter.post('/auto/runs/:id/stop', async (req, res) => res.json(await flow.stopRun(idParam(req))));
videosRouter.post('/auto/stop', async (req, res) => res.json(await flow.stopVideos(body(req, stopVideosSchema).ids)));
videosRouter.post('/:id/retry', async (req, res) => {
  await flow.retryVideo(idParam(req), req.user?.id);
  res.json(await service.getVideo(idParam(req)));
});

videosRouter.get('/:id', async (req, res) => res.json(await service.getVideo(idParam(req))));

/** Upload the generated file for an existing job */
videosRouter.post('/:id/upload', videoUpload.single('video'), async (req, res) => {
  res.json(await service.uploadVideo(req.file, body(req, uploadFieldsSchema), idParam(req), req.user?.id));
});

videosRouter.patch('/:id', async (req, res) => {
  res.json(await service.updateVideo(idParam(req), body(req, updateVideoSchema), req.user?.id));
});

videosRouter.post('/:id/select', async (req, res) => {
  await service.selectVideo(idParam(req), req.user?.id);
  res.json(await service.getVideo(idParam(req)));
});

videosRouter.delete('/:id', async (req, res) => {
  await service.deleteVideo(idParam(req), req.user?.id);
  res.status(204).end();
});

videosRouter.get('/:id/download', async (req, res) => {
  const { path, video } = await service.videoFile(idParam(req));
  const ext = path.split('.').pop() ?? 'mp4';
  res.download(path, safeName(`video-${video.postId}-${video.id}.${ext}`));
});

/**
 * Extension side: authenticated only by the run token (header X-Run-Token) the app hands to the
 * extension when a run starts. Mounted at /api/ext/videos, before requireAuth.
 */
export const extVideosRouter = Router();
const runToken = (req: Request) => req.get('x-run-token') ?? undefined;
const param = (req: Request, name: string) => String(req.params[name] ?? '');

extVideosRouter.post('/:runId/next', async (req, res) => {
  const run = await flow.authorizeRun(param(req, 'runId'), runToken(req));
  res.json(await runInWorkspace(run.workspaceId, () => flow.extNext(run)));
});
extVideosRouter.post('/:runId/ping', async (req, res) => {
  const run = await flow.authorizeRun(param(req, 'runId'), runToken(req));
  res.json(await runInWorkspace(run.workspaceId, () => flow.extStep(run, body(req, extRunStepSchema).step)));
});
/** multipart/form-data: video */
extVideosRouter.post('/:runId/videos/:videoId/file', videoUpload.single('video'), async (req, res) => {
  try {
    const run = await flow.authorizeRun(param(req, 'runId'), runToken(req));
    res.json(await runInWorkspace(run.workspaceId, () => flow.extVideoFile(run, param(req, 'videoId'), req.file)));
  } catch (err) {
    if (req.file) await deleteStoredFile(req.file.path).catch(() => undefined);
    throw err;
  }
});
extVideosRouter.post('/:runId/videos/:videoId/flow', async (req, res) => {
  const run = await flow.authorizeRun(param(req, 'runId'), runToken(req));
  res.json(await runInWorkspace(run.workspaceId, () => flow.extFlowUrl(run, param(req, 'videoId'), body(req, extFlowUrlSchema).url)));
});
extVideosRouter.post('/:runId/videos/:videoId/failed', async (req, res) => {
  const run = await flow.authorizeRun(param(req, 'runId'), runToken(req));
  res.json(await runInWorkspace(run.workspaceId, () => flow.extVideoFailed(run, param(req, 'videoId'), body(req, extVideoFailedSchema))));
});
extVideosRouter.post('/:runId/finish', async (req, res) => {
  const run = await flow.authorizeRun(param(req, 'runId'), runToken(req));
  res.json(await runInWorkspace(run.workspaceId, () => flow.extFinish(run, body(req, extRunFinishSchema))));
});
