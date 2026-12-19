import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFacebookUrl, normalizeUrl, slugify } from './url.js';

test('normalizes facebook hosts and strips tracking params', () => {
  assert.equal(normalizeUrl('https://m.facebook.com/Page/posts/1?fbclid=abc&utm_source=x#c'), 'https://www.facebook.com/Page/posts/1');
  assert.equal(normalizeUrl('https://facebook.com/Page/'), 'https://www.facebook.com/Page');
});

test('lowercases page paths only when asked', () => {
  assert.equal(normalizeUrl('https://www.facebook.com/TestPage/', { lowercasePath: true }), 'https://www.facebook.com/testpage');
  assert.equal(normalizeUrl('https://www.facebook.com/Page/posts/pfbid0AbC'), 'https://www.facebook.com/Page/posts/pfbid0AbC');
});

test('detects facebook urls', () => {
  assert.ok(isFacebookUrl('https://www.facebook.com/x'));
  assert.ok(isFacebookUrl('https://fb.watch/abc'));
  assert.ok(!isFacebookUrl('https://example.com'));
  assert.ok(!isFacebookUrl('not a url'));
});

test('slugify handles finnish letters', () => {
  assert.equal(slugify('Äiti löysi koiran järveltä!'), 'aiti-loysi-koiran-jarvelta');
});

test('facebookPageRoot keeps the id of profile.php links and drops sub-pages', async () => {
  const { facebookPageRoot } = await import('./url.js');
  assert.equal(facebookPageRoot('https://www.facebook.com/profile.php?id=61581502181838'), 'https://www.facebook.com/profile.php?id=61581502181838');
  assert.equal(facebookPageRoot('https://m.facebook.com/profile.php?id=61581502181838&sk=photos&mibextid=x'), 'https://www.facebook.com/profile.php?id=61581502181838');
  assert.equal(facebookPageRoot('https://www.facebook.com/FabulasReais/photos?ref=page'), 'https://www.facebook.com/fabulasreais');
  assert.equal(facebookPageRoot('https://www.facebook.com/people/Some-Page/61581502181838/'), 'https://www.facebook.com/profile.php?id=61581502181838');
  assert.throws(() => facebookPageRoot('https://www.facebook.com/profile.php'));
});
