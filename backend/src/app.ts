import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { env, isProd, storageRoot, webDistDir } from './config/env.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { articlesRouter } from './modules/articles/articles.routes.js';
import { assistantRouter } from './modules/assistant/assistant.routes.js';
import { recentNotices } from './lib/realtime.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { collectJobsRouter, extensionRouter } from './modules/collector/jobs/jobs.routes.js';
import { collectorRouter, postsRouter } from './modules/collector/posts.routes.js';
import { packagesRouter } from './modules/content-package/package.routes.js';
import { facebookRouter } from './modules/facebook/facebook.routes.js';
import { geminiQueueRouter } from './modules/collector/gemini-queue.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { sourcesRouter } from './modules/sources/sources.routes.js';
import { translationRouter } from './modules/translation/translation.routes.js';
import { extVideosRouter, promptTemplatesRouter, videosRouter } from './modules/video/video.routes.js';
import { workflowRouter } from './modules/workflow/workflow.routes.js';
import { wordpressRouter } from './modules/wordpress/wordpress.routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: isProd
        ? {
            directives: {
              defaultSrc: ["'self'"],
              imgSrc: ["'self'", 'data:', 'blob:'],
              mediaSrc: ["'self'", 'blob:'],
              styleSrc: ["'self'", "'unsafe-inline'"],
              frameSrc: ['https://www.facebook.com'],
            },
          }
        : false,
    }),
  );
  app.use(cors({ origin: env.CORS_ORIGINS.split(',').map((o) => o.trim()), credentials: true }));
  app.use(morgan(isProd ? 'combined' : 'dev'));
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
  app.use('/api/auth', authRouter);
  // Browser extension: authenticated per run by a one-off job token, not by the session cookie
  app.use('/api/ext/jobs', extensionRouter);
  app.use('/api/ext/videos', extVideosRouter);

  // Everything below requires a session
  const api = Router();
  api.use(requireAuth);
  api.use('/dashboard', dashboardRouter);
  api.use('/sources', sourcesRouter);
  api.use('/posts', postsRouter);
  api.use('/collector/jobs', collectJobsRouter);
  api.use('/collector', collectorRouter);
  api.use('/translations', translationRouter);
  api.use('/prompt-templates', promptTemplatesRouter);
  api.use('/videos', videosRouter);
  api.use('/articles', articlesRouter);
  api.use('/packages', packagesRouter);
  api.use('/workflow', workflowRouter);
  api.use('/settings', settingsRouter);
  api.use('/wordpress', wordpressRouter);
  api.use('/assistant', assistantRouter);
  api.use('/facebook', facebookRouter);
  api.use('/gemini-queue', geminiQueueRouter);
  api.get('/notices', (_req, res) => res.json(recentNotices()));
  app.use('/api', api);
  app.use('/api', notFoundHandler);

  // Uploaded media (images / videos) - authenticated, never directory-listed
  app.use(
    '/media',
    requireAuth,
    express.static(storageRoot, {
      index: false,
      dotfiles: 'deny',
      fallthrough: false,
      setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
    }),
  );

  // Serve the built frontend in production (single process deployment)
  if (existsSync(webDistDir)) {
    app.use(express.static(webDistDir, { index: false }));
    app.get(/^(?!\/api|\/media).*/, (_req, res) => res.sendFile(join(webDistDir, 'index.html')));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
