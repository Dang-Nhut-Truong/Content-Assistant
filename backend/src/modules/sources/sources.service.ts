import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { conflict, notFound } from '../../utils/http-error.js';
import { facebookPageRoot, normalizeUrl } from '../../utils/url.js';

/** Same address the collector uses for the Page (profile.php keeps its ?id=). */
function sourceUrl(input: string) {
  try {
    return facebookPageRoot(input);
  } catch {
    return normalizeUrl(input, { lowercasePath: true });
  }
}
import { logHistory } from '../workflow/workflow.service.js';
import type { createSourceSchema, updateSourceSchema } from './sources.schema.js';

type CreateInput = z.infer<typeof createSourceSchema>;
type UpdateInput = z.infer<typeof updateSourceSchema>;

export async function listSources(filter: { search?: string; active?: boolean }) {
  const where: Prisma.SourceWhereInput = {
    isActive: filter.active,
    ...(filter.search
      ? {
          OR: [
            { name: { contains: filter.search, mode: 'insensitive' } },
            { url: { contains: filter.search, mode: 'insensitive' } },
            { description: { contains: filter.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const sources = await prisma.source.findMany({
    where,
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { posts: true } } },
  });
  return sources.map(({ _count, ...s }) => ({ ...s, postCount: _count.posts }));
}

export async function getSource(id: string) {
  const source = await prisma.source.findUnique({ where: { id }, include: { _count: { select: { posts: true } } } });
  if (!source) throw notFound('Source');
  const { _count, ...rest } = source;
  return { ...rest, postCount: _count.posts };
}

async function assertUniqueUrl(url: string, exceptId?: string) {
  const existing = await prisma.source.findUnique({ where: { url } });
  if (existing && existing.id !== exceptId) throw conflict(`This Facebook Page is already added as "${existing.name}"`);
}

export async function createSource(input: CreateInput, userId?: string) {
  const url = sourceUrl(input.url);
  await assertUniqueUrl(url);
  const source = await prisma.source.create({
    data: { name: input.name, url, description: input.description ?? null, isActive: input.isActive ?? true },
  });
  await logHistory({ entityType: 'source', entityId: source.id, action: 'source_created', message: `Source "${source.name}" added`, userId });
  return source;
}

export async function updateSource(id: string, input: UpdateInput, userId?: string) {
  await getSource(id);
  const data: Prisma.SourceUpdateInput = { ...input };
  if (input.url) {
    data.url = sourceUrl(input.url);
    await assertUniqueUrl(data.url, id);
  }
  const source = await prisma.source.update({ where: { id }, data });
  await logHistory({ entityType: 'source', entityId: id, action: 'source_updated', message: `Source "${source.name}" updated`, userId });
  return source;
}

export async function resetWalk(id: string) {
  await getSource(id);
  await prisma.source.update({ where: { id }, data: { walkHead: null, walkTail: null, walkTailUrl: null, walkDone: false, walkAt: null } });
  return getSource(id);
}

export async function deleteSource(id: string, userId?: string) {
  const source = await getSource(id);
  // Posts keep their data; their sourceId is set to NULL by the FK rule.
  await prisma.source.delete({ where: { id } });
  await logHistory({ entityType: 'source', entityId: id, action: 'source_deleted', message: `Source "${source.name}" deleted`, userId });
}
