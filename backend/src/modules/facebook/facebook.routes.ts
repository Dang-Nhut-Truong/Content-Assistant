import { Router } from 'express';
import { body, idParam, query } from '../../middleware/validate.js';
import { candidatesSchema, slotsSchema, listSchedulesSchema, markSchema, pageSchema, planSchema, updatePageSchema } from './facebook.schema.js';
import * as service from './facebook.service.js';

export const facebookRouter = Router();

facebookRouter.get('/status', async (_req, res) => res.json(await service.status()));
facebookRouter.put('/slots', async (req, res) => res.json(await service.saveSlots(body(req, slotsSchema))));
facebookRouter.get('/pages', async (_req, res) => res.json(await service.listPages()));
facebookRouter.post('/pages', async (req, res) => res.status(201).json(await service.createPage(body(req, pageSchema))));
facebookRouter.patch('/pages/:id', async (req, res) => res.json(await service.updatePage(idParam(req), body(req, updatePageSchema))));
facebookRouter.delete('/pages/:id', async (req, res) => res.json(await service.deletePage(idParam(req))));
facebookRouter.get('/candidates', async (req, res) => res.json(await service.candidates(query(req, candidatesSchema))));
facebookRouter.post('/plan', async (req, res) => res.json(await service.plan(body(req, planSchema))));
facebookRouter.get('/schedules', async (req, res) => res.json(await service.listSchedules(query(req, listSchedulesSchema))));
facebookRouter.post('/schedules', async (req, res) => res.status(201).json(await service.markScheduled(body(req, markSchema), req.user?.id)));
facebookRouter.delete('/schedules/:id', async (req, res) => res.json(await service.removeSchedule(idParam(req))));
