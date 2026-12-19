import assert from 'node:assert/strict';
import { test } from 'node:test';
import { env } from '../config/env.js';
import { withPostSlot } from './post-queue.js';

test('posts are processed TRANSLATE_CONCURRENCY at a time, in order', async () => {
  let running = 0;
  let peak = 0;
  const started: number[] = [];
  const job = (i: number) =>
    withPostSlot(async () => {
      started.push(i);
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 20));
      running--;
    });
  await Promise.all(Array.from({ length: 7 }, (_, i) => job(i)));
  assert.equal(peak, env.TRANSLATE_CONCURRENCY);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 6]);
});

test('a stopped post is dropped from the line, and a running one frees its place at once', async () => {
  const { ticket, stopPost, StoppedError } = await import('./post-queue.js');
  const blockers = Array.from({ length: env.TRANSLATE_CONCURRENCY }, (_, i) => {
    const t = ticket(`busy-${i}`);
    return withPostSlot(() => new Promise((r) => setTimeout(r, 5000)), t).catch((e) => e);
  });
  let ranWaiting = false;
  const waitingTicket = ticket('waiting');
  const waitingJob = withPostSlot(async () => { ranWaiting = true; }, waitingTicket).catch((e) => e);
  stopPost('waiting');
  const started = Date.now();
  for (let i = 0; i < env.TRANSLATE_CONCURRENCY; i++) stopPost(`busy-${i}`);
  const results = await Promise.all(blockers);
  assert.ok(results.every((r) => r instanceof StoppedError));
  assert.ok((await waitingJob) instanceof StoppedError);
  assert.equal(ranWaiting, false);
  assert.ok(Date.now() - started < 1000);
  // The line is free again
  assert.equal(await withPostSlot(async () => 'ok', ticket('later')), 'ok');
});
