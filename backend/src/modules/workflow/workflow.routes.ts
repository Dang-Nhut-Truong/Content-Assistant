import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../middleware/validate.js';
import { pageResult, paginate, paginationSchema } from '../../utils/pagination.js';
import { listHistory } from './workflow.service.js';

export const workflowRouter = Router();

const listSchema = paginationSchema.extend({
  postId: z.string().optional(),
  entityType: z.string().optional(),
  success: z.enum(['true', 'false']).optional(),
});

workflowRouter.get('/history', async (req, res) => {
  const q = query(req, listSchema);
  const { items, total } = await listHistory({
    postId: q.postId,
    entityType: q.entityType,
    success: q.success === undefined ? undefined : q.success === 'true',
    ...paginate(q.page, q.pageSize),
  });
  res.json(pageResult(items, total, q.page, q.pageSize));
});
