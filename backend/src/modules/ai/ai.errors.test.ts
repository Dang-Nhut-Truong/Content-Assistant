import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AxiosError, type AxiosResponse } from 'axios';
import { toAiError } from './providers/openai.provider.js';

const httpError = (status: number, data: unknown) =>
  new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, { status, data } as AxiosResponse);

test('out of tokens / credit / quota is reported as quota', () => {
  assert.equal(toAiError(httpError(429, { error: { message: 'Resource has been exhausted (e.g. check quota).' } }), 'Gemini').kind, 'quota');
  assert.equal(toAiError(httpError(402, { message: 'billing_no_api_budget_configured' }), 'Mistral').kind, 'quota');
  assert.equal(toAiError(httpError(403, { error: 'Insufficient balance, please recharge' }), 'Custom').kind, 'quota');
  assert.match(toAiError(httpError(429, {}), 'Groq').message, /Groq is out of tokens or quota.*Translate with/);
});

test('input longer than the model accepts is reported as truncated, not quota', () => {
  const e = toAiError(httpError(400, { error: { message: "This model's maximum context length is 8192 tokens" } }), 'Groq');
  assert.equal(e.kind, 'truncated');
});

test('a wrong key is still a configuration error', () => {
  assert.equal(toAiError(httpError(401, { error: { message: 'Invalid API key' } }), 'OpenAI').kind, 'not_configured');
});

test('a gateway timeout (Cloudflare 524) is reported as the provider being too slow', () => {
  const e = toAiError(httpError(524, '<html>timeout</html>'), 'AI Xin Gia Re');
  assert.equal(e.kind, 'timeout');
  assert.match(e.message, /did not answer in time \(524\)/);
});

test('an error sent inside a stream keeps its message', () => {
  const e = toAiError(httpError(503, { error: { message: 'Our servers are currently overloaded.' } }), 'AI Xin Gia Re');
  assert.match(e.message, /overloaded/);
});
