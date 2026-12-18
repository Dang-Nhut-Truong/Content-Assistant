/**
 * End-to-end smoke test against a running API (npm run dev).
 * Walks the whole workflow: source → post + images → caption → video → article → package → export → complete.
 * Uses manual (editor-written) translations so it works without an AI key.
 * Everything it creates is deleted at the end.
 *
 * Usage: node scripts/smoke-test.mjs [baseUrl]   (credentials from ADMIN_EMAIL / ADMIN_PASSWORD env or defaults)
 */
const BASE = (process.argv[2] ?? 'http://localhost:4000').replace(/\/$/, '');
const EMAIL = process.env.ADMIN_EMAIL ?? 'admin';
const PASSWORD = process.env.ADMIN_PASSWORD ?? '123456';

let cookie = '';
let passed = 0;
const cleanup = [];

async function api(method, path, { json, form, expect = [200, 201, 204], raw = false } = {}) {
  const headers = { cookie };
  let body;
  if (json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form) body = form;
  const res = await fetch(`${BASE}${path}`, { method, headers, body });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  if (!expect.includes(res.status)) {
    throw new Error(`${method} ${path} → ${res.status}: ${await res.text()}`);
  }
  if (raw) return res;
  return res.status === 204 ? null : res.json();
}

function check(name, condition, detail = '') {
  if (!condition) throw new Error(`✗ ${name} ${detail}`);
  passed++;
  console.log(`  ✓ ${name}`);
}

// 1x1 PNG and a minimal MP4 header (detected as video/mp4 by magic bytes)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const MP4 = (() => {
  const b = Buffer.alloc(64);
  b.writeUInt32BE(24, 0);
  b.write('ftypmp42', 4);
  b.write('mp42isom', 16);
  return b;
})();

async function main() {
  console.log(`Smoke test against ${BASE}\n`);
  const stamp = Date.now();

  console.log('Auth');
  await api('GET', '/api/sources', { expect: [401] });
  check('protected routes require a session', true);
  await api('POST', '/api/auth/login', { json: { email: EMAIL, password: 'wrong-password' }, expect: [401] });
  check('wrong password rejected', true);
  const { user } = await api('POST', '/api/auth/login', { json: { email: EMAIL, password: PASSWORD } });
  check('login works', user?.email === EMAIL.toLowerCase());

  console.log('Sources');
  const source = await api('POST', '/api/sources', { json: { name: `Smoke ${stamp}`, url: `https://m.facebook.com/Smoke${stamp}/?ref=x` } });
  cleanup.push(() => api('DELETE', `/api/sources/${source.id}`, { expect: [204, 404] }));
  check('source created with normalised URL', source.url === `https://www.facebook.com/smoke${stamp}`);
  await api('POST', '/api/sources', { json: { name: 'dup', url: `https://www.facebook.com/SMOKE${stamp}` }, expect: [409] });
  check('duplicate source URL rejected', true);
  const toggled = await api('PATCH', `/api/sources/${source.id}`, { json: { isActive: false } });
  check('source deactivated', toggled.isActive === false);

  console.log('Collector');
  const form = new FormData();
  form.set('sourceId', source.id);
  form.set('postUrl', `https://www.facebook.com/Smoke${stamp}/posts/pfbid0Abc${stamp}?fbclid=1`);
  form.set('originalCaption', 'A brave dog saved a child from the river 🐶❤️');
  form.set('originalLanguage', 'en');
  form.set('articleUrl', 'https://example.com/dog-story');
  form.append('images', new Blob([PNG], { type: 'image/png' }), 'one.png');
  form.append('images', new Blob([PNG], { type: 'application/octet-stream' }), 'two.png');
  const post = await api('POST', '/api/posts', { form });
  cleanup.unshift(() => api('DELETE', `/api/posts/${post.id}`, { expect: [204, 404] }));
  check('post collected with 2 images', post.images.length === 2);
  check('emoji stored correctly (UTF-8 database)', post.originalCaption.includes('🐶❤️'));
  check('tracking params stripped from post URL', !post.postUrl.includes('fbclid'));
  check('article draft created from article URL', post.article?.status === 'DRAFT');
  check('status COLLECTED', post.status === 'COLLECTED');

  const bad = new FormData();
  bad.set('originalCaption', 'x');
  bad.append('images', new Blob([Buffer.from('not an image')], { type: 'image/png' }), 'fake.png');
  await api('POST', '/api/posts', { form: bad, expect: [400] });
  check('fake image rejected by content check', true);

  const dup = new FormData();
  dup.set('originalCaption', 'x');
  dup.set('postUrl', post.postUrl);
  await api('POST', '/api/posts', { form: dup, expect: [409] });
  check('duplicate post URL rejected', true);

  const media = await fetch(`${BASE}${post.images[0].url}`);
  check('media requires auth', media.status === 401);
  const mediaAuth = await fetch(`${BASE}${post.images[0].url}`, { headers: { cookie } });
  check('media served with session', mediaAuth.status === 200);

  const preview = await api('POST', '/api/collector/preview', { json: { url: post.postUrl } });
  check('URL preview detects duplicate and source', preview.duplicateOf?.id === post.id && preview.matchedSource?.id === source.id);

  console.log('Caption translation');
  const settings = await api('GET', '/api/settings');
  if (!settings.ai.configured) {
    await api('POST', `/api/translations/caption/${post.id}`, { json: {}, expect: [503] });
    const after = await api('GET', `/api/posts/${post.id}`);
    check('missing AI key → clear 503, post not marked failed', after.status === 'COLLECTED');
  } else {
    console.log('  • AI provider configured - skipping not-configured check');
  }
  const manual = await api('POST', `/api/translations/caption/${post.id}/manual`, { json: { text: 'Rohkea koira pelasti lapsen joesta 🐶❤️' } });
  check('manual Finnish caption saved', manual.provider === 'manual');
  let p = await api('GET', `/api/posts/${post.id}`);
  check('status CAPTION_TRANSLATED', p.status === 'CAPTION_TRANSLATED');
  await api('PATCH', `/api/translations/${manual.id}`, { json: { editedText: 'Rohkea koira pelasti pienen lapsen joesta 🐶❤️' } });
  await api('POST', `/api/translations/${manual.id}/approve`);
  p = await api('GET', `/api/posts/${post.id}`);
  check('approved caption uses edited text', p.finalCaption === 'Rohkea koira pelasti pienen lapsen joesta 🐶❤️');
  check('status VIDEO_PENDING', p.status === 'VIDEO_PENDING');

  console.log('Video (Google Flow assisted)');
  const templates = await api('GET', '/api/prompt-templates');
  check('prompt templates available', templates.length > 0);
  const job = await api('POST', '/api/videos/jobs', {
    json: { postId: post.id, imageId: post.images[0].id, templateId: templates[0].id, prompt: templates[0].prompt },
  });
  check('generation job created', job.status === 'GENERATING');
  await api('PATCH', `/api/videos/${job.id}`, { json: { status: 'FAILED', error: 'Flow rejected the image' } });
  p = await api('GET', `/api/posts/${post.id}`);
  check('failed generation → FAILED, caption kept', p.status === 'FAILED' && p.finalCaption !== null);
  const retry = await api('POST', '/api/videos/jobs', { json: { postId: post.id, imageId: post.images[0].id, prompt: 'retry prompt' } });
  const vform = new FormData();
  vform.append('video', new Blob([MP4], { type: 'video/mp4' }), 'flow.mp4');
  vform.set('durationSec', '8');
  vform.set('width', '720');
  vform.set('height', '1280');
  const video = await api('POST', `/api/videos/${retry.id}/upload`, { form: vform });
  check('video uploaded and READY', video.status === 'READY' && video.isSelected);
  const dl = await api('GET', `/api/videos/${video.id}/download`, { raw: true });
  check('video download has attachment header', (dl.headers.get('content-disposition') ?? '').includes('attachment'));
  p = await api('GET', `/api/posts/${post.id}`);
  check('status ARTICLE_PENDING after retry', p.status === 'ARTICLE_PENDING');

  console.log('Article');
  const articleId = p.article.id;
  await api('POST', `/api/articles/${articleId}/approve`, { expect: [400] });
  check('empty article cannot be approved', true);
  const art = await api('PATCH', `/api/articles/${articleId}`, {
    json: {
      originalTitle: 'Dog saves child',
      originalContent: 'A dog jumped into the river and saved a child.',
      usagePermission: 'PERMITTED',
      finnishTitle: 'Koira pelasti lapsen joesta',
      finnishContent: '<p>Koira hyppäsi jokeen ja pelasti lapsen.</p>',
      categories: ['Eläimet'],
      tags: ['koira', 'pelastus', 'koira'],
      attribution: 'Lähde: example.com',
      featuredImageId: post.images[0].id,
    },
  });
  check('manual Finnish article → TRANSLATED, tags deduplicated', art.status === 'TRANSLATED' && art.tags.length === 2);
  const approved = await api('POST', `/api/articles/${articleId}/approve`);
  check('article approved with Finnish slug', approved.status === 'APPROVED' && approved.slug === 'koira-pelasti-lapsen-joesta');

  console.log('Content package');
  const ready = await api('GET', `/api/packages/readiness/${post.id}`);
  check('package readiness all green', ready.ready === true);
  const pkg = await api('POST', `/api/packages/build/${post.id}`);
  check('package built', pkg.status === 'READY' && pkg.captionFi === p.finalCaption && pkg.video?.id === video.id);
  const zip = await api('GET', `/api/packages/${pkg.id}/export`, { raw: true });
  const zipBytes = Buffer.from(await zip.arrayBuffer());
  check('ZIP export produced', zipBytes.subarray(0, 2).toString() === 'PK' && zipBytes.length > 200);
  const done = await api('POST', `/api/packages/${pkg.id}/complete`);
  check('package completed', done.status === 'COMPLETED' && done.completedAt);
  p = await api('GET', `/api/posts/${post.id}`);
  check('post status COMPLETED', p.status === 'COMPLETED');
  check('workflow history recorded', p.history.length >= 10);

  console.log('Automatic collection (extension API)');
  const { job: cj, token: cjToken } = await api('POST', '/api/collector/jobs', { json: { pageUrl: `https://www.facebook.com/Smoke${stamp}/posts`, count: 2, autoTranslate: false } });
  // Stop the run first (a failed check must not leave it 'running', which blocks new collections), then delete it
  cleanup.push(async () => {
    await api('POST', `/api/collector/jobs/${cj.id}/cancel`, { expect: [200, 404, 409] }).catch(() => {});
    await api('DELETE', `/api/collector/jobs/${cj.id}`, { expect: [204, 404, 409] });
  });
  check('run created for the existing source', cj.sourceId === source.id && cj.status === 'PENDING' && cjToken.length > 30);
  const ext = async (action, { json, form, token = cjToken, expect = [200, 201] } = {}) => {
    const res = await fetch(`${BASE}/api/ext/jobs/${cj.id}/${action}`, {
      method: 'POST',
      headers: { 'x-collect-token': token, ...(json ? { 'content-type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : form,
    });
    if (!expect.includes(res.status)) throw new Error(`ext ${action} → ${res.status}: ${await res.text()}`);
    return res.json();
  };
  await ext('start', { json: {}, token: 'wrong', expect: [401] });
  check('extension needs the run token', true);
  await ext('start', { json: { pageName: 'Smoke Page' } });
  const extPostUrl = `https://www.facebook.com/smoke${stamp}/posts/pfbidEXT${stamp}`;
  const filtered = await ext('filter', { json: { urls: [post.postUrl + '?__cft__[0]=x', extPostUrl] } });
  check('already collected posts filtered out', filtered.fresh.length === 1 && filtered.fresh[0] === extPostUrl);
  const extForm = new FormData();
  extForm.set('postUrl', extPostUrl);
  extForm.set('caption', 'Auto collected caption ✨');
  extForm.set('articleUrl', 'https://example.com/story?fbclid=abc');
  extForm.append('images', new Blob([PNG], { type: 'image/png' }), 'image-1.png');
  const added = await ext('posts', { form: extForm });
  cleanup.push(() => api('DELETE', `/api/posts/${added.postId}`, { expect: [204, 404] }));
  const dupForm = new FormData();
  dupForm.set('postUrl', extPostUrl);
  dupForm.set('caption', 'again');
  const dupResult = await ext('posts', { form: dupForm });
  check('duplicate post skipped', dupResult.status === 'skipped' && dupResult.reason === 'duplicate');
  const finished = await ext('finish', { json: {} });
  const extPost = await api('GET', `/api/posts/${added.postId}`);
  check(
    'auto-collected post saved with image, article draft and source',
    extPost.images.length === 1 && extPost.article?.status === 'DRAFT' && extPost.sourceId === source.id && extPost.collectionMethod === 'extension',
  );
  check('run finished with counts', finished.status === 'DONE' && finished.collected === 1 && finished.skipped === 1);
  await ext('posts', { form: dupForm, expect: [409] });
  check('finished run rejects more posts', true);

  console.log('Dashboard');
  const dash = await api('GET', '/api/dashboard');
  check('dashboard totals', dash.totals.totalPosts >= 1 && dash.totals.completedPackages >= 1);

  console.log(`\nAll ${passed} checks passed ✅`);
}

main()
  .catch((err) => {
    console.error(`\n${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const fn of cleanup) {
      try {
        await fn();
      } catch (err) {
        console.warn('cleanup failed:', err.message);
      }
    }
  });
