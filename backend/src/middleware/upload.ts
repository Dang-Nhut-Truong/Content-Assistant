import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import type { RequestHandler } from 'express';
import { tmpDir } from '../lib/storage.js';
import { currentWorkspace, runInWorkspace } from '../lib/workspace.js';

/**
 * Multer writes to storage/tmp. The client-sent MIME type is not trusted: the real file type is
 * checked from its magic bytes in persistUpload(), which rejects and deletes anything else.
 */
const diskStorage = multer.diskStorage({
  destination: tmpDir,
  filename: (_req, _file, cb) => cb(null, `${randomUUID()}.upload`),
});

const MB = 1024 * 1024;

/**
 * Multer reads the upload in stream callbacks, where the request's workspace is lost: give it back
 * to the handlers that come after.
 */
function keepWorkspace(m: multer.Multer) {
  const wrap = (mw: RequestHandler): RequestHandler => (req, res, next) => {
    const ws = currentWorkspace();
    void mw(req, res, (err?: unknown) => (ws ? runInWorkspace(ws, () => next(err)) : next(err)));
  };
  return {
    single: (name: string) => wrap(m.single(name)),
    array: (name: string, max?: number) => wrap(m.array(name, max)),
  };
}

export const imageUpload = keepWorkspace(multer({
  storage: diskStorage,
  limits: { fileSize: env.MAX_IMAGE_SIZE_MB * MB, files: 20 },
}));

export const videoUpload = keepWorkspace(multer({
  storage: diskStorage,
  limits: { fileSize: env.MAX_VIDEO_SIZE_MB * MB, files: 1 },
}));
