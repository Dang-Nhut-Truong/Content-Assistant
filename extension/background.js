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

async function run(job, appTabId) {
  let tabId;
  try {
    // Photos tab first; when it shows no post photos, read the Page feed instead
    let mode = 'photos';
    let listUrl = photosUrl(job.pageUrl);
    const tab = await chrome.tabs.create({ url: listUrl, active: true });
    tabId = tab.id;
    await loadUrl(tabId);
    await sleep(between(3500, 5000));
    const probe = await call(tabId, 'scanPhotos', { rounds: 1 }).catch(() => ({ items: [] }));
    if (!probe.items.length) {
      mode = 'feed';
      listUrl = job.pageUrl;
      await loadUrl(tabId, listUrl);
      await sleep(between(3500, 5000));
    }
    const scanFn = mode === 'photos' ? 'scanPhotos' : 'scanStep';
    const extractFn = mode === 'photos' ? 'extractPhoto' : 'extract';

    const pageName = await call(tabId, 'pageName');
    const { count, requireArticle = true } = await api(job, 'start', { pageName });

    const tried = new Set(); // posts already opened in this run (kept or skipped)
    const feed = new Map();
    let created = 0;
    let loggedOut = false;
    let noArticle = 0;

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
        const scan = await call(tabId, scanFn, { rounds: 2 });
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
        const fromFeed = feed.get(url);
        await loadUrl(tabId, url);
        await sleep(between(2500, 4000));

        let data = {};
        try {
          data = await call(tabId, extractFn, { pageName });
        } catch (e) {
          console.warn('[FCA] extract failed', url, e);
        }

        // Check the article link first: no link, no download
        if (requireArticle && !data.articleUrl) {
          noArticle++;
          await api(job, 'skip', { postUrl: url, reason: 'no_article' });
          await sleep(between(1200, 2200));
          continue;
        }

        // The longest copy is the complete one (the post page usually has the full text)
        const captions = [data.caption, fromFeed?.caption].map((c) => (c || '').trim());
        const caption = captions.sort((a, b) => b.length - a.length)[0];

        // Before downloading any image: collected before (same post, caption or article link)?
        // Does the article link still open? The app keeps the first link that works.
        const check = await api(job, 'check', { postUrl: url, caption, articleUrls: data.articleUrls ?? (data.articleUrl ? [data.articleUrl] : []) });
        if (check.skip) {
          await sleep(between(1000, 2000));
          continue;
        }
        data.articleUrl = check.articleUrl ?? null;
        let images = (data.images?.length ? data.images : fromFeed?.images ?? []).slice(0, 20);

        // The post shows reduced images; each photo page has the full-size one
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
        if (result.status === 'created') created++;
        await sleep(between(1500, 3000));
      }
    }

    if (!created && !tried.size) {
      const reason = loggedOut
        ? 'Facebook asked to log in. Log in to Facebook in this Chrome, then start again.'
        : feed.size
          ? 'All posts the Page showed were already collected.'
          : 'No posts found on this Page.';
      await api(job, 'finish', feed.size && !loggedOut ? {} : { error: reason });
      return;
    }
    if (noArticle) console.info(`[FCA] skipped ${noArticle} post(s) without an article link`);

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
