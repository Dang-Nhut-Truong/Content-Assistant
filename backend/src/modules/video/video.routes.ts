import { Router } from 'express';
import { env } from '../../config/env.js';
import { videoUpload } from '../../middleware/upload.js';
import { body, idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import { safeName } from '../../lib/storage.js';
import * as templates from './prompt-templates.service.js';
import { createJobSchema, templateSchema, updateTemplateSchema, updateVideoSchema, uploadFieldsSchema, videoQueueSchema } from './video.schema.js';
import * as service from './video.service.js';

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
