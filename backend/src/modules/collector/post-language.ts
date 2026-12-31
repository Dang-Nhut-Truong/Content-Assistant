import { prisma } from '../../lib/prisma.js';

/**
 * The language each post is translated into (two letters, e.g. "it"): its newest translation, else the
 * target language of the collection that brought it in (same Page, started before the post was
 * collected), else the given fallback. Used to pick the country of the image and video prompts.
 */
export async function postLanguages(postIds: string[], fallback = 'fi'): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!postIds.length) return out;
  const rows = await prisma.translation.findMany({
    where: { postId: { in: postIds } },
    orderBy: { createdAt: 'desc' },
    select: { postId: true, targetLanguage: true },
  });
  for (const r of rows) if (r.postId && !out.has(r.postId)) out.set(r.postId, short(r.targetLanguage));

  const rest = postIds.filter((id) => !out.has(id));
  if (rest.length) {
    const posts = await prisma.contentPost.findMany({ where: { id: { in: rest } }, select: { id: true, sourceId: true, collectedAt: true } });
    const jobs = await prisma.collectJob.findMany({
      where: { sourceId: { in: [...new Set(posts.map((p) => p.sourceId).filter((s): s is string => !!s))] } },
      orderBy: { createdAt: 'desc' },
      select: { sourceId: true, createdAt: true, targetLanguage: true },
    });
    for (const p of posts) {
      const job = jobs.find((j) => j.sourceId === p.sourceId && j.createdAt <= p.collectedAt);
      if (job) out.set(p.id, short(job.targetLanguage));
    }
  }
  for (const id of postIds) if (!out.has(id)) out.set(id, fallback);
  return out;
}

const short = (lang: string) => lang.split('-')[0].toLowerCase();
