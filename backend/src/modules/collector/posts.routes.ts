import { Router } from 'express';
import { imageUpload } from '../../middleware/upload.js';
import { body, idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import { availableIntegrations } from './integrations/index.js';
import { listPostsSchema, postFieldsSchema, postIdsSchema, previewSchema, reorderImagesSchema, stopPostsSchema, updatePostSchema } from './posts.schema.js';
import * as service from './posts.service.js';

export const postsRouter = Router();
export const collectorRouter = Router();

// ─── Collector helpers ───────────────────────────────────────
collectorRouter.get('/integrations', (_req, res) => {
  res.json(availableIntegrations());
});

collectorRouter.post('/preview', async (req, res) => {
  const { url } = body(req, previewSchema);
  res.json(await service.previewUrl(url));
});

// ─── Posts ───────────────────────────────────────────────────
postsRouter.get('/', async (req, res) => {
  const q = query(req, listPostsSchema);
  const { items, total } = await service.listPosts({ ...q, ...paginate(q.page, q.pageSize) });
  res.json(pageResult(items, total, q.page, q.pageSize));
});

/** Deletes the selected posts with their media: { ids } */
postsRouter.post('/delete', async (req, res) => {
  const { ids } = body(req, postIdsSchema);
  res.json(await service.deletePosts(ids, req.user?.id));
});

/** Stops caption translation / WordPress publishing that is waiting or running: { ids } or { ids: 'all' } */
postsRouter.post('/stop', async (req, res) => {
  const { ids } = body(req, stopPostsSchema);
  res.json(await service.stopPosts(ids, req.user?.id));
});

postsRouter.get('/:id', async (req, res) => {
  res.json(await service.getPost(idParam(req)));
});

/** multipart/form-data: text fields + images[] */
postsRouter.post('/', imageUpload.array('images', 20), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const fields = body(req, postFieldsSchema);
  res.status(201).json(await service.createPost(fields, files, req.user?.id));
});

postsRouter.patch('/:id', async (req, res) => {
  res.json(await service.updatePost(idParam(req), body(req, updatePostSchema), req.user?.id));
});

postsRouter.delete('/:id', async (req, res) => {
  await service.deletePost(idParam(req), req.user?.id);
  res.status(204).end();
});

postsRouter.post('/:id/images', imageUpload.array('images', 20), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  res.status(201).json(await service.addImages(idParam(req), files, req.user?.id));
});

postsRouter.put('/:id/images/order', async (req, res) => {
  const { imageIds } = body(req, reorderImagesSchema);
  await service.reorderImages(idParam(req), imageIds);
  res.json({ ok: true });
});

/** The prompt to remake this post's images by hand (people / setting / flag of its language). */
postsRouter.get('/:id/remake-prompt', async (req, res) => {
  const lang = typeof req.query.language === 'string' && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(req.query.language) ? req.query.language : undefined;
  res.json(await service.remakePrompt(idParam(req), lang));
});

/** multipart/form-data: image — replaces the image's file with a remade one */
postsRouter.put('/:id/images/:imageId', imageUpload.single('image'), async (req, res) => {
  res.json(await service.replaceImage(idParam(req), idParam(req, 'imageId'), req.file, req.user?.id));
});

postsRouter.delete('/:id/images/:imageId', async (req, res) => {
  await service.deleteImage(idParam(req), idParam(req, 'imageId'), req.user?.id);
  res.status(204).end();
});
