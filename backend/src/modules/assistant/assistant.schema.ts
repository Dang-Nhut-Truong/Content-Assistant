import { z } from 'zod';

const part = z.record(z.string(), z.unknown());

export const chatSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  /** The conversation so far, as returned by the last answer (kept in the browser). */
  history: z
    .array(z.object({ role: z.enum(['user', 'model']), parts: z.array(part).max(50) }))
    .max(200)
    .default([]),
});
