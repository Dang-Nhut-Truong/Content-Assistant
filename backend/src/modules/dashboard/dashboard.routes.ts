import { Router } from 'express';
import { dashboardStats } from './dashboard.service.js';

export const dashboardRouter = Router();

dashboardRouter.get('/', async (_req, res) => {
  res.json(await dashboardStats());
});
