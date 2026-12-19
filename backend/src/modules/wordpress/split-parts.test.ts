import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitIntoParts } from './wordpress.service.js';

test('long text is split at paragraphs, nothing lost, each part within the limit', () => {
  const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ` + 'Words of the story go here. '.repeat(8).trim());
  const text = paragraphs.join('\n\n');
  const parts = splitIntoParts(text, 1000);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 1000));
  assert.equal(parts.join('\n\n'), text);
});

test('one huge paragraph is cut at sentence ends', () => {
  const text = 'This is one sentence of a very long paragraph. '.repeat(100).trim();
  const parts = splitIntoParts(text, 800);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 800 && /\.$/.test(p)));
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), text);
});
