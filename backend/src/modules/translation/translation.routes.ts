import { Router } from 'express';
import { body, idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import {
  listTranslationsSchema,
  manualCaptionSchema,
  queueSchema,
  translateArticleSchema,
  translateCaptionSchema,
  updateTranslationSchema,
} from './translation.schema.js';
import * as service from './translation.service.js';

export const translationRouter = Router();

translationRouter.get('/', async (req, res) => {
  res.json(await service.listTranslations(query(req, listTranslationsSchema)));
});

translationRouter.get('/queue', async (req, res) => {
  const q = query(req, queueSchema);
  const { items, total } = await service.translationQueue({ search: q.search, filter: q.filter, ...paginate(q.page, q.pageSize) });
  res.json(pageResult(items, total, q.page, q.pageSize));
});

translationRouter.post('/caption/:postId', async (req, res) => {
  res.status(201).json(await service.translateCaption(idParam(req, 'postId'), body(req, translateCaptionSchema), req.user?.id));
});

translationRouter.post('/article/:postId', async (req, res) => {
  res.status(201).json(await service.translateArticle(idParam(req, 'postId'), body(req, translateArticleSchema), req.user?.id));
});

translationRouter.patch('/:id', async (req, res) => {
  res.json(await service.updateTranslation(idParam(req), body(req, updateTranslationSchema), req.user?.id));
});

translationRouter.post('/:id/approve', async (req, res) => {
  res.json(await service.approveTranslation(idParam(req), req.user?.id));
});

translationRouter.post('/:id/reject', async (req, res) => {
  res.json(await service.rejectTranslation(idParam(req), req.user?.id));
});

translationRouter.post('/caption/:postId/manual', async (req, res) => {
  const { text } = body(req, manualCaptionSchema);
  res.status(201).json(await service.manualCaption(idParam(req, 'postId'), text, req.user?.id));
});
