import { z } from 'zod';
import { isFacebookUrl } from '../../utils/url.js';

const facebookUrl = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine(isFacebookUrl, 'Must be a facebook.com URL');

export const createSourceSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(150),
  url: facebookUrl,
  description: z.string().trim().max(2000).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const updateSourceSchema = createSourceSchema.partial();

export const listSourcesSchema = z.object({
  search: z.string().trim().optional(),
  active: z.enum(['true', 'false']).optional(),
});
