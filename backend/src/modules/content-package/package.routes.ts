import { Router } from 'express';
import { z } from 'zod';
import { idParam, query } from '../../middleware/validate.js';
import { pageResult, paginate } from '../../utils/pagination.js';
import * as service from './package.service.js';

export const packagesRouter = Router();

const listSchema = z.object({
  status: z.enum(['DRAFT', 'READY', 'COMPLETED']).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

packagesRouter.get('/', async (req, res) => {
  const q = query(req, listSchema);
  const { items, total } = await service.listPackages({ status: q.status, search: q.search, ...paginate(q.page, q.pageSize) });
  res.json(pageResult(items, total, q.page, q.pageSize));
});

packagesRouter.get('/candidates', async (_req, res) => res.json(await service.candidates()));
packagesRouter.get('/readiness/:postId', async (req, res) => res.json(await service.readiness(idParam(req, 'postId'))));
packagesRouter.post('/build/:postId', async (req, res) => res.json(await service.buildPackage(idParam(req, 'postId'), req.user?.id)));

packagesRouter.get('/:id', async (req, res) => res.json(await service.getPackage(idParam(req))));
packagesRouter.post('/:id/complete', async (req, res) => res.json(await service.setPackageStatus(idParam(req), 'COMPLETED', req.user?.id)));
packagesRouter.post('/:id/reopen', async (req, res) => res.json(await service.setPackageStatus(idParam(req), 'READY', req.user?.id)));
packagesRouter.get('/:id/export', async (req, res) => {
  await service.exportPackage(idParam(req), res, req.user?.id);
});
packagesRouter.delete('/:id', async (req, res) => {
  await service.deletePackage(idParam(req), req.user?.id);
  res.status(204).end();
});
