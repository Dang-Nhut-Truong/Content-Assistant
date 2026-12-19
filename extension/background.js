// Runs one collection at a time: opens the Page in a new tab of this (logged-in) Chrome, scrolls
// until it has enough new posts, opens each post to read its full caption (expanding "See more") and
// the article link in the comments, skips posts without one (when the run asks for it), then
// uploads each kept post with its full-size images using the run's one-off token.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const between = (min, max) => min + Math.random() * (max - min);

class StopError extends Error {}

let runningJobId = null;

// Content scripts only reach pages loaded after install: add the bridge to app tabs already open
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({ url: chrome.runtime.getManifest().content_scripts[0].matches });
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['bridge.js'] }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'start') return false;
  const job = msg.job;
  if (!job?.jobId || !job?.token || !job?.apiBase || !job?.pageUrl) {
    sendResponse({ error: 'Invalid collection request' });
    return false;
  }
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api$/.test(job.apiBase)) {
    sendResponse({ error: 'The app must run on localhost' });
    return false;
  }
  if (runningJobId) {
    sendResponse({ error: 'Another collection is already running in this browser' });
    return false;
  }
  runningJobId = job.jobId;
  sendResponse({ ok: true });
  run(job, sender.tab?.id).finally(() => {
    runningJobId = null;
  });
  return false;
});

async function api(job, action, payload) {
  const isForm = payload instanceof FormData;
  const res = await fetch(`${job.apiBase}/ext/jobs/${job.jobId}/${action}`, {
    method: 'POST',
    headers: { 'X-Collect-Token': job.token, ...(isForm ? {} : { 'Content-Type': 'application/json' }) },
    body: isForm ? payload : JSON.stringify(payload ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409) throw new StopError(data?.error?.message || 'Collection stopped');
  if (!res.ok) throw new Error(data?.error?.message || `App returned HTTP ${res.status}`);
  return data;
}

/** Navigates the tab (or waits for the first load) and resolves when the page has loaded. */
function loadUrl(tabId, url) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(); // Facebook keeps loading in the background; work with what is there
    }, 30000);
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    if (url) chrome.tabs.update(tabId, { url }).catch((e) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      reject(e);
    });
  });
}

async function call(tabId, fn, arg) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['facebook.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (name, a) => window.__fcaCollector[name](a),
    args: [fn, arg ?? {}],
  });
  if (!res) throw new Error('Could not read the Facebook tab');
  return res.result;
}

async function downloadImage(src, index) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`image HTTP ${res.status}`);
  const blob = await res.blob();
  const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  return { blob, name: `image-${index + 1}.${ext}` };
}

/** The Page's Photos tab ("See all photos"): every post photo opens with its caption and comments. */
function photosUrl(pageUrl) {
  const u = new URL(pageUrl);
  if (u.pathname.startsWith('/profile.php')) {
    u.searchParams.set('sk', 'photos');
    return u.toString();
  }
  const path = u.pathname.replace(/\/+$/, '').replace(/\/(photos|photos_by|posts|reels|videos|about)(\/.*)?$/, '');
  return `${u.origin}${path}/photos`;
}

/** One address per photo (fbid), whatever extra parameters the viewer adds. */
function photoKey(href) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (/^\/photo(\.php)?\/?$/.test(u.pathname) && u.searchParams.get('fbid')) {
    return `https://www.facebook.com/photo/?fbid=${u.searchParams.get('fbid')}`;
  }
  if (/\/photos\/[^/]+\/\d+/.test(u.pathname)) return `https://www.facebook.com${u.pathname.replace(/\/$/, '')}`;
  return null;
}

/** Most photos the walk looks at in one run (a safety stop; Pages rarely have this many). */
const MAX_PHOTOS = 2000;

/**
 * Keeps one post whose page is open and read: skips it without an article link (when asked),
 * asks the app whether it was collected before and which article link opens, then downloads the
 * images and uploads it. Returns 'created', 'no_article' or 'skipped'.
 */
async function collectOne(job, tabId, url, data, { requireArticle, fromFeed }) {
  if (requireArticle && !data.articleUrl) {
    await api(job, 'skip', { postUrl: url, reason: 'no_article' });
    return 'no_article';
  }

  // The longest copy is the complete one (the post page usually has the full text)
  const captions = [data.caption, fromFeed?.caption].map((c) => (c || '').trim());
  const caption = captions.sort((a, b) => b.length - a.length)[0];

  // Before downloading any image: collected before (same post, caption or article link)?
  // Does the article link still open? The app keeps the first link that works.
  const check = await api(job, 'check', { postUrl: url, caption, articleUrls: data.articleUrls ?? (data.articleUrl ? [data.articleUrl] : []) });
  if (check.skip) return 'skipped';
  data.articleUrl = check.articleUrl ?? null;
  let images = (data.images?.length ? data.images : fromFeed?.images ?? []).slice(0, 20);

  // A feed post shows reduced images; each photo page has the full-size one
  if (data.photoLinks?.length) {
    const full = [];
    for (const link of data.photoLinks) {
      await loadUrl(tabId, link);
      await sleep(between(1800, 2800));
      const big = await call(tabId, 'photo').catch(() => null);
      if (big?.src) full.push(big.src);
    }
    if (full.length >= images.length) images = full;
  }

  const form = new FormData();
  form.set('postUrl', url);
  form.set('caption', caption);
  if (data.articleUrl) form.set('articleUrl', data.articleUrl);
  for (const [i, src] of images.entries()) {
    try {
      const { blob, name } = await downloadImage(src, i);
      form.append('images', blob, name);
    } catch (e) {
      console.warn('[FCA] image download failed', src, e);
    }
  }
  const result = await api(job, 'posts', form);
  return result.status === 'created' ? 'created' : 'skipped';
}

/**
 * Photos tab: opens the first photo, then steps through the viewer with its "next" arrow.
 * Photos already collected are passed over without being read. The walk ends when the number is
 * reached, when the viewer comes back to a photo already seen (it wraps around after the last),
 * or when there is no next photo; the app is then told how far it went.
 */
async function walkPhotos(job, tabId, firstUrl, { count, requireArticle, pageName }) {
  const walk = { photos: 0, known: 0, noArticle: 0, reachedEnd: false };
  const seen = new Set();
  let created = 0;

  await loadUrl(tabId, firstUrl);
  await sleep(between(2500, 4000));

  for (let step = 0; step < MAX_PHOTOS; step++) {
    const { url: href } = await chrome.tabs.get(tabId);
    const url = photoKey(href);
    if (!url || seen.has(url)) {
      walk.reachedEnd = true; // left the viewer, or back at a photo already seen: all were gone through
      break;
    }
    seen.add(url);
    walk.photos++;

    const { fresh } = await api(job, 'filter', { urls: [url] });
    let read = false;
    if (!fresh.length) {
      walk.known++;
    } else {
      read = true;
      let data = {};
      try {
        data = await call(tabId, 'extractPhoto', { pageName });
      } catch (e) {
        console.warn('[FCA] extract failed', url, e);
      }
      const outcome = await collectOne(job, tabId, url, data, { requireArticle });
      if (outcome === 'created') created++;
      else if (outcome === 'no_article') walk.noArticle++;
      else walk.known++;
    }
    if (created >= count) break;

    const next = await call(tabId, 'nextPhoto').catch(() => ({ moved: false }));
    if (!next.moved) {
      walk.reachedEnd = true;
      break;
    }
    await sleep(read ? between(1500, 2800) : between(700, 1200));
  }
  console.info('[FCA] photo walk', walk, `created ${created}`);
  return { created, walk };
}

/** Page feed (when the Page has no Photos grid): scroll for new posts, then open each one. */
async function readFeed(job, tabId, { count, requireArticle, pageName }) {
  const listUrl = job.pageUrl;
  const tried = new Set();
  const feed = new Map();
  let created = 0;
  let loggedOut = false;

  // Several passes: when posts without an article link are skipped, scroll further for more
  for (let pass = 0; pass < 5 && created < count; pass++) {
    if (pass > 0) {
      await loadUrl(tabId, listUrl);
      await sleep(between(3000, 4500));
    }

    // 1. Scroll the Page until it shows enough posts not collected or tried before
    const want = (count - created) * (requireArticle ? 2 : 1) + 3;
    let candidates = [];
    let lastSize = -1;
    let idle = 0;
    for (let step = 0; step < 80; step++) {
      const scan = await call(tabId, 'scanStep', { rounds: 2 });
      loggedOut = scan.loggedOut;
      for (const item of scan.items) {
        const known = feed.get(item.url);
        if (!known || (item.caption || '').length > (known.caption || '').length) feed.set(item.url, item);
      }
      const { fresh } = await api(job, 'filter', { urls: [...feed.keys()] });
      candidates = fresh.filter((u) => !tried.has(u));
      if (candidates.length >= want) break;
      if (feed.size === lastSize) {
        idle++;
        if (idle >= 4 || (scan.atEnd && idle >= 2)) break;
      } else idle = 0;
      lastSize = feed.size;
    }
    if (!candidates.length) break;

    // 2. Open each post: full caption, article link in the comments, then the images
    for (const url of candidates) {
      if (created >= count) break;
      tried.add(url);
      await loadUrl(tabId, url);
      await sleep(between(2500, 4000));
      let data = {};
      try {
        data = await call(tabId, 'extract', { pageName });
      } catch (e) {
        console.warn('[FCA] extract failed', url, e);
      }
      const outcome = await collectOne(job, tabId, url, data, { requireArticle, fromFeed: feed.get(url) });
      if (outcome === 'created') created++;
      await sleep(between(1200, 2800));
    }
  }
  return { created, tried: tried.size, seen: feed.size, loggedOut };
}

async function run(job, appTabId) {
  let tabId;
  try {
    const tab = await chrome.tabs.create({ url: photosUrl(job.pageUrl), active: true });
    tabId = tab.id;
    await loadUrl(tabId);
    await sleep(between(3500, 5000));
    const first = await call(tabId, 'firstPhoto').catch(() => ({ url: null, loggedOut: false }));

    if (!first.url && first.loggedOut) {
      await api(job, 'finish', { error: 'Facebook asked to log in. Log in to Facebook in this Chrome, then start again.' });
      return;
    }

    if (!first.url) {
      // No Photos grid: read the Page feed instead
      await loadUrl(tabId, job.pageUrl);
      await sleep(between(3500, 5000));
    }
    const pageName = await call(tabId, 'pageName');
    const { count, requireArticle = true } = await api(job, 'start', { pageName });

    if (first.url) {
      const { walk } = await walkPhotos(job, tabId, first.url, { count, requireArticle, pageName });
      await api(job, 'finish', { walk });
      return;
    }

    const res = await readFeed(job, tabId, { count, requireArticle, pageName });
    if (!res.created && !res.tried) {
      const reason = res.loggedOut
        ? 'Facebook asked to log in. Log in to Facebook in this Chrome, then start again.'
        : res.seen
          ? null
          : 'No posts found on this Page.';
      await api(job, 'finish', reason ? { error: reason } : {});
      return;
    }
    await api(job, 'finish', {});
  } catch (err) {
    if (!(err instanceof StopError)) {
      console.error('[FCA] collection failed', err);
      await api(job, 'finish', { error: String(err?.message || err).slice(0, 900) }).catch(() => {});
    }
  } finally {
    if (tabId) await chrome.tabs.remove(tabId).catch(() => {});
    if (appTabId) await chrome.tabs.update(appTabId, { active: true }).catch(() => {});
  }
}
