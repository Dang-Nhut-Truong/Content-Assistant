import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completenessWarning } from './translation.service.js';

const para = 'Tämä on pitkä kappale, jossa on riittävästi tekstiä testiä varten. '.repeat(2);
const original = Array.from({ length: 6 }, () => para).join('\n\n');

test('a full translation has no warning', () => {
  assert.equal(completenessWarning(original, original), null);
  assert.equal(completenessWarning('short caption', 'x'), null);
});

test('a much shorter translation is flagged', () => {
  const half = Array.from({ length: 2 }, () => para).join('\n\n');
  const w = completenessWarning(original, half);
  assert.match(w ?? '', /may be incomplete.*% as long.*2 of 6 paragraphs/);
});
