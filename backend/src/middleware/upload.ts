import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { tmpDir } from '../lib/storage.js';

/**
 * Multer writes to storage/tmp. The client-sent MIME type is not trusted: the real file type is
 * checked from its magic bytes in persistUpload(), which rejects and deletes anything else.
 */
const diskStorage = multer.diskStorage({
  destination: tmpDir,
  filename: (_req, _file, cb) => cb(null, `${randomUUID()}.upload`),
});

const MB = 1024 * 1024;

export const imageUpload = multer({
  storage: diskStorage,
  limits: { fileSize: env.MAX_IMAGE_SIZE_MB * MB, files: 20 },
});

export const videoUpload = multer({
  storage: diskStorage,
  limits: { fileSize: env.MAX_VIDEO_SIZE_MB * MB, files: 1 },
});
