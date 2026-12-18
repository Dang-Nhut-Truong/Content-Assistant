import { prisma } from '../../lib/prisma.js';
import { absolutePath } from '../../lib/storage.js';
import { captionHash, hammingDistance, imageHash, IMAGE_MATCH_BITS, isInformativeHash } from '../../lib/dedupe.js';
import { normalizeUrl } from '../../utils/url.js';

export type DuplicateReason = 'url' | 'article' | 'caption' | 'image';

export const DUPLICATE_MESSAGES: Record<DuplicateReason, string> = {
  url: 'Skipped a post that was already collected',
  article: 'Skipped a post whose article link was already collected',
  caption: 'Skipped a post with the same caption as one already collected',
  image: 'Skipped a post with the same image as one already collected',
};

/**
 * Looks for a post collected before: same post URL, same article link, same caption (ignoring
 * emoji, spacing and links) or a picture that matches one already stored.
 */
export async function findDuplicate(input: {
  postUrl?: string | null;
  articleUrl?: string | null;
  caption?: string | null;
  imageHashes?: (string | null)[];
}): Promise<{ postId: string; reason: DuplicateReason } | null> {
  if (input.postUrl) {
    let url = input.postUrl;
    try {
      url = normalizeUrl(url);
    } catch {
      /* keep as given */
    }
    const hit = await prisma.contentPost.findUnique({ where: { postUrl: url }, select: { id: true } });
    if (hit) return { postId: hit.id, reason: 'url' };
  }
  if (input.articleUrl) {
    const hit = await prisma.contentPost.findFirst({ where: { articleUrl: input.articleUrl }, select: { id: true } });
    if (hit) return { postId: hit.id, reason: 'article' };
  }
  const hash = captionHash(input.caption);
  if (hash) {
    const hit = await prisma.contentPost.findFirst({ where: { captionHash: hash }, select: { id: true } });
    if (hit) return { postId: hit.id, reason: 'caption' };
  }
  const hashes = (input.imageHashes ?? []).filter((h): h is string => !!h && isInformativeHash(h));
  if (hashes.length) {
    const known = await prisma.contentImage.findMany({ where: { dhash: { not: null } }, select: { postId: true, dhash: true } });
    for (const h of hashes) {
      const hit = known.find((k) => isInformativeHash(k.dhash!) && hammingDistance(h, k.dhash!) <= IMAGE_MATCH_BITS);
      if (hit) return { postId: hit.postId, reason: 'image' };
    }
  }
  return null;
}

/** Fills in fingerprints for posts and images stored before duplicate detection existed. */
export async function backfillFingerprints() {
  let posts = 0;
  let images = 0;
  const missingPosts = await prisma.contentPost.findMany({ where: { captionHash: null }, select: { id: true, originalCaption: true } });
  for (const p of missingPosts) {
    const hash = captionHash(p.originalCaption);
    if (hash) {
      await prisma.contentPost.update({ where: { id: p.id }, data: { captionHash: hash } });
      posts++;
    }
  }
  const missingImages = await prisma.contentImage.findMany({ where: { dhash: null }, select: { id: true, storagePath: true } });
  for (const img of missingImages) {
    const hash = await imageHash(absolutePath(img.storagePath));
    if (hash) {
      await prisma.contentImage.update({ where: { id: img.id }, data: { dhash: hash } });
      images++;
    }
  }
  return { posts, images };
}
