import { Router } from 'express';
import { body, idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import { extractArticle } from './article-extractor.js';
import { createArticleSchema, extractSchema, listArticlesSchema, updateArticleSchema } from './articles.schema.js';
import * as service from './articles.service.js';

export const articlesRouter = Router();

articlesRouter.get('/', async (req, res) => {
  const q = query(req, listArticlesSchema);
  const { items, total } = await service.listArticles({ search: q.search, status: q.status, ...paginate(q.page, q.pageSize) });
  res.json(pageResult(items, total, q.page, q.pageSize));
});

articlesRouter.get('/taxonomy', async (_req, res) => res.json(await service.taxonomy()));

articlesRouter.post('/extract', async (req, res) => {
  const { url, includeContent } = body(req, extractSchema);
  res.json(await extractArticle(url, includeContent));
});

articlesRouter.post('/', async (req, res) => {
  const { postId, originalUrl } = body(req, createArticleSchema);
  res.status(201).json(await service.createArticle(postId, originalUrl, req.user?.id));
});

articlesRouter.get('/:id', async (req, res) => res.json(await service.getArticle(idParam(req))));

articlesRouter.patch('/:id', async (req, res) => {
  res.json(await service.updateArticle(idParam(req), body(req, updateArticleSchema), req.user?.id));
});

articlesRouter.post('/:id/approve', async (req, res) => res.json(await service.setArticleStatus(idParam(req), 'approve', req.user?.id)));
articlesRouter.post('/:id/reject', async (req, res) => res.json(await service.setArticleStatus(idParam(req), 'reject', req.user?.id)));
articlesRouter.post('/:id/reopen', async (req, res) => res.json(await service.setArticleStatus(idParam(req), 'reopen', req.user?.id)));

articlesRouter.delete('/:id', async (req, res) => {
  await service.deleteArticle(idParam(req), req.user?.id);
  res.status(204).end();
});
