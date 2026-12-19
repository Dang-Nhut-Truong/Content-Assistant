import { env } from '../config/env.js';

/**
 * One line for all background work on collected posts (caption translation + WordPress article):
 * TRANSLATE_CONCURRENCY posts at a time (default 2), the others wait and start in order.
 * Used by collection runs and by Retry / Translate & publish on a post.
 */
const CONCURRENCY = env.TRANSLATE_CONCURRENCY;
let active = 0;
const waiting: (() => void)[] = [];

export async function withPostSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}
