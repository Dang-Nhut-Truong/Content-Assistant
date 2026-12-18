import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveStatus, type TrackState } from './workflow.status.js';

const base: TrackState = { captionStatus: 'NONE', videoStatuses: [], articleStatus: null, packageStatus: null };

test('new collected post', () => {
  assert.equal(deriveStatus(base), 'COLLECTED');
});

test('caption tracks', () => {
  assert.equal(deriveStatus({ ...base, captionStatus: 'PENDING' }), 'CAPTION_TRANSLATION_PENDING');
  assert.equal(deriveStatus({ ...base, captionStatus: 'TRANSLATED' }), 'CAPTION_TRANSLATED');
  assert.equal(deriveStatus({ ...base, captionStatus: 'FAILED' }), 'FAILED');
});

test('video track after approved caption', () => {
  const s = { ...base, captionStatus: 'APPROVED' as const };
  assert.equal(deriveStatus(s), 'VIDEO_PENDING');
  assert.equal(deriveStatus({ ...s, videoStatuses: ['GENERATING'] }), 'VIDEO_PENDING');
  assert.equal(deriveStatus({ ...s, videoStatuses: ['FAILED'] }), 'FAILED');
  // a failed retry does not lose an earlier ready video
  assert.equal(deriveStatus({ ...s, videoStatuses: ['FAILED', 'READY'] }), 'VIDEO_READY');
});

test('article track and package', () => {
  const s: TrackState = { ...base, captionStatus: 'APPROVED', videoStatuses: ['READY'], articleStatus: 'DRAFT' };
  assert.equal(deriveStatus(s), 'ARTICLE_PENDING');
  assert.equal(deriveStatus({ ...s, articleStatus: 'TRANSLATED' }), 'ARTICLE_TRANSLATED');
  assert.equal(deriveStatus({ ...s, articleStatus: 'APPROVED' }), 'ARTICLE_APPROVED');
  assert.equal(deriveStatus({ ...s, articleStatus: 'APPROVED', packageStatus: 'READY' }), 'PACKAGE_READY');
  assert.equal(deriveStatus({ ...s, articleStatus: 'APPROVED', packageStatus: 'COMPLETED' }), 'COMPLETED');
});

test('posts without article skip the article track', () => {
  const s: TrackState = { ...base, captionStatus: 'APPROVED', videoStatuses: ['READY'] };
  assert.equal(deriveStatus(s), 'VIDEO_READY');
  assert.equal(deriveStatus({ ...s, packageStatus: 'READY' }), 'PACKAGE_READY');
});
