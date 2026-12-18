import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { notFound } from '../../utils/http-error.js';
import { logHistory } from '../workflow/workflow.service.js';
import type { templateSchema, updateTemplateSchema } from './video.schema.js';

export const listTemplates = () =>
  prisma.promptTemplate.findMany({ orderBy: [{ isDefault: 'desc' }, { usageCount: 'desc' }, { name: 'asc' }] });

export async function createTemplate(input: z.infer<typeof templateSchema>, userId?: string) {
  const t = await prisma.$transaction(async (tx) => {
    if (input.isDefault) await tx.promptTemplate.updateMany({ data: { isDefault: false } });
    return tx.promptTemplate.create({ data: { ...input, isDefault: input.isDefault ?? false } });
  });
  await logHistory({ entityType: 'template', entityId: t.id, action: 'template_created', message: `Prompt template "${t.name}" created`, userId });
  return t;
}

export async function updateTemplate(id: string, input: z.infer<typeof updateTemplateSchema>, userId?: string) {
  if (!(await prisma.promptTemplate.findUnique({ where: { id } }))) throw notFound('Prompt template');
  const t = await prisma.$transaction(async (tx) => {
    if (input.isDefault) await tx.promptTemplate.updateMany({ where: { NOT: { id } }, data: { isDefault: false } });
    return tx.promptTemplate.update({ where: { id }, data: input });
  });
  await logHistory({ entityType: 'template', entityId: id, action: 'template_updated', message: `Prompt template "${t.name}" updated`, userId });
  return t;
}

export async function deleteTemplate(id: string, userId?: string) {
  const t = await prisma.promptTemplate.findUnique({ where: { id } });
  if (!t) throw notFound('Prompt template');
  await prisma.promptTemplate.delete({ where: { id } });
  await logHistory({ entityType: 'template', entityId: id, action: 'template_deleted', message: `Prompt template "${t.name}" deleted`, userId });
}
