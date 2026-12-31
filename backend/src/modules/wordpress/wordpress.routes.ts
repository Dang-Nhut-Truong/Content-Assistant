import { Router } from 'express';
import { body, idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import { listPublicationsSchema, republishSchema, retryPublishSchema, siteSchema, updateSiteSchema } from './wordpress.schema.js';
import * as service from './wordpress.service.js';

export const wordpressRouter = Router();

wordpressRouter.get('/sites', async (_req, res) => res.json(await service.listSites()));
wordpressRouter.post('/sites', async (req, res) => res.status(201).json(await service.createSite(body(req, siteSchema))));
wordpressRouter.patch('/sites/:id', async (req, res) => res.json(await service.updateSite(idParam(req), body(req, updateSiteSchema))));
wordpressRouter.delete('/sites/:id', async (req, res) => {
  await service.deleteSite(idParam(req));
  res.status(204).end();
});
wordpressRouter.post('/sites/:id/test', async (req, res) => res.json(await service.testSite(idParam(req))));
wordpressRouter.get('/sites/:id/categories', async (req, res) => res.json(await service.listCategories(idParam(req))));

// Publish (again) a collected post's article: same steps as the automatic run, in the background
/** The post's news article as plain text, for translating it in the browser. */
wordpressRouter.get('/posts/:id/article', async (req, res) => res.json(await service.prepareArticle(idParam(req))));

wordpressRouter.post('/posts/:id/republish', async (req, res) => res.status(202).json(await service.republishSaved(idParam(req), body(req, republishSchema), req.user?.id)));
wordpressRouter.post('/posts/:id/publish', async (req, res) => res.status(202).json(await service.retryPublish(idParam(req), body(req, retryPublishSchema), req.user?.id)));

wordpressRouter.get('/publications', async (req, res) => {
  const q = query(req, listPublicationsSchema);
  const { items, total } = await service.listPublications({ postId: q.postId, ...paginate(q.page, q.pageSize) });
  res.json(pageResult(items, total, q.page, q.pageSize));
});
