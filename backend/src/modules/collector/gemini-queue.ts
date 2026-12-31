import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { publicMediaUrl } from '../../lib/storage.js';
import { refresh } from '../../lib/realtime.js';
import { body, idParam } from '../../middleware/validate.js';
import { notFound } from '../../utils/http-error.js';
import { countryOf, imagePromptFor } from '../settings/image-prompt.js';

/**
 * The Gemini queue: collected images waiting to be remade by hand on Gemini (free, on the web). The
 * app shows them one by one with the prompt; the picture pasted back replaces the image
 * (PUT /posts/:id/images/:imageId clears it from the queue).
 */
export const geminiQueueRouter = Router();

/** The language each post is translated to (its newest translation, else Finnish). */
async function languages(postIds: string[]) {
  const rows = await prisma.translation.findMany({ where: { postId: { in: postIds } }, orderBy: { createdAt: 'desc' }, select: { postId: true, targetLanguage: true } });
  const map = new Map<string, string>();
  for (const r of rows) if (r.postId && !map.has(r.postId)) map.set(r.postId, r.targetLanguage.split('-')[0]);
  return map;
}

export async function queueList() {
  const images = await prisma.contentImage.findMany({
    where: { geminiQueued: true },
    orderBy: [{ createdAt: 'asc' }, { position: 'asc' }],
    take: 200,
    include: { post: { select: { id: true, finalCaption: true, originalCaption: true } } },
  });
  const langs = await languages([...new Set(images.map((i) => i.postId))]);
  return images.map((img) => {
    const lang = langs.get(img.postId) ?? 'fi';
    return {
      id: img.id,
      postId: img.postId,
      url: publicMediaUrl(img.storagePath),
      mimeType: img.mimeType,
      caption: (img.post.finalCaption || img.post.originalCaption || '').replace(/\s+/g, ' ').slice(0, 140),
      language: lang,
      country: countryOf(lang),
      prompt: imagePromptFor(lang),
    };
  });
}

/** Puts every image of these posts in the queue (images not remade yet). */
export async function queuePosts(postIds: string[]) {
  const { count } = await prisma.contentImage.updateMany({ where: { postId: { in: postIds }, remadeAt: null }, data: { geminiQueued: true } });
  refresh('gemini-queue');
  return { queued: count };
}

geminiQueueRouter.get('/', async (_req, res) => res.json(await queueList()));

geminiQueueRouter.post('/', async (req, res) => {
  const { postIds } = body(req, z.object({ postIds: z.array(z.string().min(1)).min(1).max(500) }));
  res.json(await queuePosts(postIds));
});

/** Leaves the image as it is and takes it out of the queue. */
geminiQueueRouter.post('/:id/skip', async (req, res) => {
  const id = idParam(req);
  const img = await prisma.contentImage.findUnique({ where: { id }, select: { id: true } });
  if (!img) throw notFound('Image');
  await prisma.contentImage.update({ where: { id }, data: { geminiQueued: false } });
  refresh('gemini-queue');
  res.json({ ok: true });
});
