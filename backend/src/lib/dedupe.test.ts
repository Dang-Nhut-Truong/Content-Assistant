import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { captionHash, hammingDistance, imageHash, isInformativeHash } from './dedupe.js';

const long = 'A Patroa Chamou a Babá de Ladra… Mas o Menino Recuperou a Verdade no Tablet 😳';

test('captions that differ only in emoji, spacing, case or links match', () => {
  assert.equal(captionHash(long), captionHash('a patroa chamou a babá de ladra...  mas o menino recuperou a verdade no tablet https://x.co/1'));
  assert.notEqual(captionHash(long), captionHash('O pai foi ao noivado da filha de uniforme de pedreiro'));
  assert.equal(captionHash('Continua 👇'), null); // too short to compare
});

test('the same picture re-encoded and resized still matches; a different one does not', async () => {
  const w = 300;
  const h = 200;
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    raw[i] = (x * 255) / w; raw[i + 1] = (y * 255) / h; raw[i + 2] = ((x + y) % 64) * 4;
  }
  const img = sharp(raw, { raw: { width: w, height: h, channels: 3 } });
  const original = await img.clone().png().toBuffer();
  const copy = await img.clone().resize(150, 100).jpeg({ quality: 40 }).toBuffer();
  const other = await img.clone().flop().png().toBuffer();
  const [a, b, c] = await Promise.all([imageHash(original), imageHash(copy), imageHash(other)]);
  assert.ok(a && b && c);
  assert.ok(hammingDistance(a, b) <= 4, `copy distance ${hammingDistance(a, b)}`);
  assert.ok(hammingDistance(a, c) > 10, `other distance ${hammingDistance(a, c)}`);
  assert.equal(await imageHash(Buffer.from('not an image')), null);
});

test('blank pictures are never treated as the same image', async () => {
  const blank = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const hash = await imageHash(blank);
  assert.ok(hash);
  assert.equal(isInformativeHash(hash), false);
});
