import { env } from '../config/env.js';

/**
 * One line for all background work on collected posts (caption translation + WordPress article):
 * TRANSLATE_CONCURRENCY posts at a time (default 2), the others wait and start in order.
 * Used by collection runs and by Retry / Translate & publish on a post.
 *
 * A post's work can be stopped (Stop button, or deleting the post): a waiting post is dropped
 * when its turn comes, and a running one gives its place back at once. The work itself checks
 * `stillWanted` before each step, so a stopped article is never published afterwards.
 */
const CONCURRENCY = env.TRANSLATE_CONCURRENCY;
let active = 0;
const waiting: (() => void)[] = [];

/** Shown on a post whose WordPress publishing was stopped. */
export const STOPPED_MESSAGE = 'Stopped by you. Click Retry to translate and publish it again.';

export class StoppedError extends Error {
  constructor() {
    super('Stopped by you');
    this.name = 'StoppedError';
  }
}

/** Bumped each time a post is stopped: work started before the bump is no longer wanted. */
const generations = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();

export interface PostTicket {
  postId: string;
  gen: number;
}

/** Taken when work on a post is queued; it stays valid until the post is stopped. */
export function ticket(postId: string): PostTicket {
  return { postId, gen: generations.get(postId) ?? 0 };
}

export function stillWanted(t: PostTicket | undefined) {
  return !t || (generations.get(t.postId) ?? 0) === t.gen;
}

export function throwIfStopped(t: PostTicket | undefined) {
  if (!stillWanted(t)) throw new StoppedError();
}

/** Stops every queued or running piece of work on the post. */
export function stopPost(postId: string) {
  generations.set(postId, (generations.get(postId) ?? 0) + 1);
  const fns = listeners.get(postId);
  listeners.delete(postId);
  fns?.forEach((fn) => fn());
}

/** The promise, or a StoppedError as soon as the ticket's post is stopped. */
function untilStopped<T>(t: PostTicket, p: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onStop = () => reject(new StoppedError());
    let set = listeners.get(t.postId);
    if (!set) listeners.set(t.postId, (set = new Set()));
    set.add(onStop);
    const done = () => {
      listeners.get(t.postId)?.delete(onStop);
      if (listeners.get(t.postId)?.size === 0) listeners.delete(t.postId);
    };
    p.then(
      (v) => { done(); resolve(v); },
      (e) => { done(); reject(e); },
    );
  });
}

export async function withPostSlot<T>(fn: () => Promise<T>, t?: PostTicket): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    throwIfStopped(t);
    const work = fn();
    if (!t) return await work;
    work.catch(() => undefined); // keeps running in the background after a stop; its errors are not wanted
    return await untilStopped(t, work);
  } finally {
    active--;
    waiting.shift()?.();
  }
}
