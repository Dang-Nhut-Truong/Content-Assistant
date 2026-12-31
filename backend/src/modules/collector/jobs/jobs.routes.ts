import { Router, type Request } from 'express';
import { runInWorkspace } from '../../../lib/workspace.js';
import { deleteStoredFile } from '../../../lib/storage.js';
import { imageUpload } from '../../../middleware/upload.js';
import { body, idParam } from '../../../middleware/validate.js';
import { createJobSchema, extArticleSchema, extFilterSchema, extFinishSchema, extCheckSchema, extPostSchema, extSkipSchema, extMarkSchema, extStartSchema, extTranslatedSchema } from './jobs.schema.js';
import * as service from './jobs.service.js';

/** App side: requires the normal session. Mounted at /api/collector/jobs. */
export const collectJobsRouter = Router();

collectJobsRouter.get('/', async (_req, res) => {
  res.json(await service.listJobs());
});

collectJobsRouter.post('/', async (req, res) => {
  res.status(201).json(await service.createJob(body(req, createJobSchema), req.user?.id));
});

/** Clears the finished runs from the list (posts are kept). */
collectJobsRouter.post('/clear', async (_req, res) => {
  res.json(await service.clearJobs());
});

collectJobsRouter.get('/:id', async (req, res) => {
  res.json(await service.getJob(idParam(req)));
});

collectJobsRouter.post('/:id/cancel', async (req, res) => {
  res.json(await service.cancelJob(idParam(req)));
});

collectJobsRouter.delete('/:id', async (req, res) => {
  await service.deleteJob(idParam(req));
  res.status(204).end();
});

/**
 * Extension side: authenticated only by the one-off job token (header X-Collect-Token), which
 * the app hands to the extension when a run starts. Mounted at /api/ext/jobs, before requireAuth.
 */
export const extensionRouter = Router();

const token = (req: Request) => req.get('x-collect-token') ?? undefined;

extensionRouter.post('/:id/start', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extStart(job, body(req, extStartSchema).pageName)));
});

extensionRouter.post('/:id/filter', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extFilter(job, body(req, extFilterSchema).urls)));
});

/** multipart/form-data: postUrl, caption, articleUrl + images[] */
extensionRouter.post('/:id/posts', imageUpload.array('images', 20), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  try {
    const job = await service.authorizeExtension(idParam(req), token(req));
    res.status(201).json(await runInWorkspace(job.workspaceId, () => service.extAddPost(job, body(req, extPostSchema), files)));
  } catch (err) {
    await Promise.all(files.map((f) => deleteStoredFile(f.path).catch(() => undefined)));
    throw err;
  }
});

extensionRouter.post('/:id/check', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extCheck(job, body(req, extCheckSchema))));
});

extensionRouter.post('/:id/skip', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extSkip(job, body(req, extSkipSchema).reason)));
});

extensionRouter.post('/:id/article', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extArticle(job, body(req, extArticleSchema).postId)));
});

extensionRouter.post('/:id/translated', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extTranslated(job, body(req, extTranslatedSchema))));
});

extensionRouter.post('/:id/mark', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  res.json(await runInWorkspace(job.workspaceId, () => service.extMark(job, body(req, extMarkSchema))));
});

extensionRouter.post('/:id/finish', async (req, res) => {
  const job = await service.authorizeExtension(idParam(req), token(req));
  const { error, walk, note } = body(req, extFinishSchema);
  res.json(await runInWorkspace(job.workspaceId, () => service.extFinish(job, error, walk, note)));
});
