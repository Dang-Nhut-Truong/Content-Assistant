import { Router } from 'express';
import { body, idParam, query } from '../../middleware/validate.js';
import { createSourceSchema, listSourcesSchema, updateSourceSchema } from './sources.schema.js';
import * as service from './sources.service.js';

export const sourcesRouter = Router();

sourcesRouter.get('/', async (req, res) => {
  const q = query(req, listSourcesSchema);
  res.json(await service.listSources({ search: q.search, active: q.active === undefined ? undefined : q.active === 'true' }));
});

sourcesRouter.get('/:id', async (req, res) => {
  res.json(await service.getSource(idParam(req)));
});

sourcesRouter.post('/', async (req, res) => {
  res.status(201).json(await service.createSource(body(req, createSourceSchema), req.user?.id));
});

sourcesRouter.patch('/:id', async (req, res) => {
  res.json(await service.updateSource(idParam(req), body(req, updateSourceSchema), req.user?.id));
});

/** Forgets where the photo walk got to: the next run starts again from the first photo. */
sourcesRouter.post('/:id/reset-walk', async (req, res) => {
  res.json(await service.resetWalk(idParam(req)));
});

sourcesRouter.delete('/:id', async (req, res) => {
  await service.deleteSource(idParam(req), req.user?.id);
  res.status(204).end();
});
