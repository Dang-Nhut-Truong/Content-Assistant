import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, stat, copyFile } from 'node:fs/promises';
import { dirname, join, normalize, relative, resolve, sep } from 'node:path';
import { fileTypeFromFile } from 'file-type';
import { storageRoot } from '../config/env.js';
import { badRequest } from '../utils/http-error.js';

export type MediaKind = 'images' | 'videos';

const ALLOWED: Record<MediaKind, Record<string, string>> = {
  images: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' },
  videos: { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' },
};

export const tmpDir = join(storageRoot, 'tmp');

export async function ensureStorageDirs() {
  await Promise.all(['images', 'videos', 'tmp', 'exports'].map((d) => mkdir(join(storageRoot, d), { recursive: true })));
}

/** Resolves a storage-relative path to an absolute one, refusing anything outside the storage root. */
export function absolutePath(storagePath: string): string {
  const abs = resolve(storageRoot, normalize(storagePath));
  if (abs !== storageRoot && !abs.startsWith(storageRoot + sep)) throw badRequest('Invalid storage path');
  return abs;
}

export interface StoredFile {
  storagePath: string;
  mimeType: string;
  size: number;
  originalName: string;
}

/**
 * Validates an uploaded temp file by its real content (magic bytes), then moves it into
 * storage/<kind>/<yyyy>/<mm>/<uuid>.<ext>. The temp file is always removed on failure.
 */
export async function persistUpload(file: Express.Multer.File, kind: MediaKind): Promise<StoredFile> {
  try {
    const detected = await fileTypeFromFile(file.path);
    const ext = detected ? ALLOWED[kind][detected.mime] : undefined;
    if (!detected || !ext) {
      throw badRequest(
        `"${file.originalname}" is not an allowed ${kind === 'images' ? 'image (JPG, PNG, WEBP, GIF, AVIF)' : 'video (MP4, MOV, WEBM)'} file`,
      );
    }
    const now = new Date();
    const rel = join(kind, String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), `${randomUUID()}.${ext}`);
    const dest = absolutePath(rel);
    await mkdir(dirname(dest), { recursive: true });
    await moveFile(file.path, dest);
    const { size } = await stat(dest);
    return { storagePath: rel.split(sep).join('/'), mimeType: detected.mime, size, originalName: safeName(file.originalname) };
  } catch (err) {
    await rm(file.path, { force: true });
    throw err;
  }
}

async function moveFile(from: string, to: string) {
  try {
    await rename(from, to);
  } catch {
    // rename fails across drives on Windows - fall back to copy + delete
    await copyFile(from, to);
    await rm(from, { force: true });
  }
}

export async function deleteStoredFile(storagePath: string | null | undefined) {
  if (!storagePath) return;
  try {
    await rm(absolutePath(storagePath), { force: true });
  } catch (err) {
    console.warn('[storage] could not delete', storagePath, err);
  }
}

export function safeName(name: string): string {
  return name.replace(/[^\w.\- ]+/g, '_').slice(0, 150) || 'file';
}

export function publicMediaUrl(storagePath: string | null | undefined): string | null {
  return storagePath ? `/media/${storagePath.split(sep).join('/')}` : null;
}

export function relativeToStorage(abs: string) {
  return relative(storageRoot, abs);
}
