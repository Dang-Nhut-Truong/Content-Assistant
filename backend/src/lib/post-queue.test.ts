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
