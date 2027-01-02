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
async function collectOne(job, tabId, url, data, { requireArticle, fromFeed, onCreated }) {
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
  if (result.status !== 'created') return 'skipped';
  if (onCreated) await onCreated(result.postId, caption, Boolean(data.articleUrl));
  return 'created';
}

// ─── Chrome's built-in translator (translator chosen in the app: "Chrome built-in translator") ───

const TRANSLATE_CHUNK = 1500;
const sendTo = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg);

/** Opens the translator page in a background tab (once per run). */
async function openTranslator() {
  const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('translator.html'), active: false });
  await loadUrl(tab.id);
  await sleep(300);
  return tab.id;
}

/** Plain text in pieces of about TRANSLATE_CHUNK characters, cut at line breaks. */
function chunks(text) {
  const out = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    if (cur && cur.length + line.length + 1 > TRANSLATE_CHUNK) {
      out.push(cur);
      cur = line;
    } else cur = cur ? `${cur}\n${line}` : line;
  }
  out.push(cur);
  return out;
}

/**
 * Makes sure the translator for this language is ready. The first time Chrome needs one click to
 * download it: the translator tab is brought to the front until the user has clicked.
 */
async function ensureLanguage(tr, cfg, sample, workTabId) {
  const prep = await sendTo(tr.tabId, { type: 'tr-prepare', source: cfg.sourceLanguage, target: cfg.targetLanguage, sample });
  if (prep?.error) throw new Error(prep.error);
  if (!prep?.needsClick) return prep.source;
  await chrome.tabs.update(tr.tabId, { active: true });
  const until = Date.now() + 10 * 60_000;
  while (Date.now() < until) {
    await sleep(2000);
    const r = await sendTo(tr.tabId, { type: 'tr-ready' });
    if (r?.ok) {
      await chrome.tabs.update(workTabId, { active: true }).catch(() => {});
      return r.source;
    }
  }
  throw new Error('Chrome\'s translator was not allowed to download (click the button in the translator tab).');
}

async function translateWith(tr, source, target, text) {
  const parts = [];
  for (const piece of chunks(text)) {
    const r = await sendTo(tr.tabId, { type: 'tr-translate', source, target, text: piece });
    if (r?.error) throw new Error(r.error);
    parts.push(r.text);
  }
  return parts.join('\n');
}

/** After a post is uploaded: translate its caption and its news article in Chrome, then send them to the app. */
async function translatePost(job, cfg, tr, workTabId, postId, caption, hasArticle) {
  const out = { postId };
  let article = null;
  if (cfg.publish && hasArticle) {
    article = await api(job, 'article', { postId });
    if (article?.error) article = null; // the app recorded why
  }
  const sample = article?.content || caption;
  let source;
  try {
    source = await ensureLanguage(tr, cfg, sample, workTabId);
  } catch (e) {
    const msg = String(e?.message || e).slice(0, 900);
    if (cfg.translateCaptions && caption) out.captionError = msg;
    if (article) out.articleError = msg;
    await api(job, 'translated', out);
    return;
  }
  if (cfg.translateCaptions && caption) {
    try {
      out.caption = await translateWith(tr, source, cfg.targetLanguage, caption);
    } catch (e) {
      out.captionError = String(e?.message || e).slice(0, 900);
    }
  }
  if (article) {
    try {
      const title = article.title ? await translateWith(tr, source, cfg.targetLanguage, article.title) : '';
      const content = await translateWith(tr, source, cfg.targetLanguage, article.content);
      out.article = { title: title || content.split('\n')[0].slice(0, 200), content, sourceUrl: article.sourceUrl };
    } catch (e) {
      out.articleError = `Chrome translator: ${String(e?.message || e)}`.slice(0, 900);
    }
  }
  await api(job, 'translated', out);
}

/** Opens a photo address directly; true when the viewer is there (the photo still exists). */
async function jumpTo(tabId, href) {
  await loadUrl(tabId, href);
  await sleep(between(2500, 4000));
  const r = await call(tabId, 'isViewer').catch(() => ({ ok: false }));
  return Boolean(r.ok && photoKey(r.url));
}

/**
 * Photos tab: opens the first photo, then steps through the viewer with its "next" arrow.
 * Photos already collected are passed over without being read.
 *
 * The Page remembers where the walk got to (marks from the app): the newest photo already gone
 * through (head) and the furthest one reached (tail). A new run first takes the photos added since
 * (from the first photo down to the head), then opens the tail directly and goes on from there,
 * instead of stepping through every older photo again. When an earlier run already went through
 * all photos (done), only the new ones are looked at.
 *
 * The walk ends when the number is reached, when the viewer comes back to a photo already seen (it
 * wraps around after the last), or when there is no next photo; the app is then told how far it went.
 */
async function walkPhotos(job, tabId, firstUrl, { count, requireArticle, pageName, onCreated, marks }) {
  const walk = { photos: 0, known: 0, noArticle: 0, reachedEnd: false, resumed: false, upToDate: false };
  const seen = new Set();
  const firstKey = photoKey(firstUrl);
  const mark = (data) => api(job, 'mark', data).catch((e) => console.warn('[FCA] mark failed', e));
  let created = 0;
  let lastTail = null;
  // 'new': photos added since the last run (down to its head); 'old': from the mark on
  let phase = marks?.head ? 'new' : 'old';
  if (!marks?.head && firstKey) await mark({ head: firstKey, done: false });

  await loadUrl(tabId, firstUrl);
  await sleep(between(2500, 4000));

  for (let step = 0; step < MAX_PHOTOS; step++) {
    const { url: href } = await chrome.tabs.get(tabId);
    const url = photoKey(href);

    if (phase === 'new' && url && url === marks.head) {
      // Every new photo has been looked at: the first photo is now the newest one gone through
      if (firstKey) await mark({ head: firstKey });
      if (marks.done) {
        walk.upToDate = true;
        walk.reachedEnd = true;
        break;
      }
      phase = 'old';
      if (marks.tailUrl && marks.tail && marks.tail !== url && !seen.has(marks.tail)) {
        if (await jumpTo(tabId, marks.tailUrl)) {
          seen.add(url);
          walk.resumed = true;
          continue;
        }
        // The marked photo is gone: go on from here instead
        console.info('[FCA] marked photo not found, going on from the newest old photo');
        await loadUrl(tabId, href);
        await sleep(between(2500, 4000));
      }
    }

    if (!url || seen.has(url)) {
      // Left the viewer, or back at a photo already seen: every photo was gone through
      walk.reachedEnd = true;
      await mark({ done: true, ...(firstKey ? { head: firstKey } : {}) });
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
      const outcome = await collectOne(job, tabId, url, data, { requireArticle, onCreated });
      if (outcome === 'created') created++;
      else if (outcome === 'no_article') walk.noArticle++;
      else walk.known++;
    }
    // Furthest photo reached among the older ones: the next run goes on from here
    if (phase === 'old' && url !== lastTail) {
      lastTail = url;
      await mark({ tail: url, tailUrl: href });
    }
    if (created >= count) break;

    const next = await call(tabId, 'nextPhoto').catch(() => ({ moved: false }));
    if (!next.moved) {
      walk.reachedEnd = true;
      await mark({ done: true, ...(firstKey ? { head: firstKey } : {}) });
      break;
    }
    await sleep(read ? between(1500, 2800) : between(700, 1200));
  }
  console.info('[FCA] photo walk', walk, `created ${created}`);
  return { created, walk };
}

/** Page feed (when the Page has no Photos grid): scroll for new posts, then open each one. */
async function readFeed(job, tabId, { count, requireArticle, pageName, onCreated }) {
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
      const outcome = await collectOne(job, tabId, url, data, { requireArticle, fromFeed: feed.get(url), onCreated });
      if (outcome === 'created') created++;
      await sleep(between(1200, 2800));
    }
  }
  return { created, tried: tried.size, seen: feed.size, loggedOut };
}

async function run(job, appTabId) {
  let tabId;
  const tr = { tabId: null };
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
    const cfg = await api(job, 'start', { pageName });
    const { count, requireArticle = true } = cfg;
    // "Also make videos": a Flow run alongside, in its own window, fed by the posts collected here
    if (cfg.video?.runId && !runningVideoRun) {
      runningVideoRun = cfg.video.runId;
      runVideos({ runId: cfg.video.runId, token: cfg.video.token, apiBase: job.apiBase, parallel: job.videoParallel }, { ownWindow: true }).finally(() => {
        runningVideoRun = null;
      });
      await sleep(1500);
      await chrome.tabs.update(tabId, { active: true }).catch(() => {});
    }
    let onCreated;
    if (cfg.translator === 'browser' && (cfg.translateCaptions || cfg.publish)) {
      tr.tabId = await openTranslator();
      await chrome.tabs.update(tabId, { active: true }).catch(() => {});
      // One post failing (a bad article, a refused translation) never stops the run: note it, go on
      onCreated = async (postId, caption, hasArticle) => {
        try {
          await translatePost(job, cfg, tr, tabId, postId, caption, hasArticle);
        } catch (e) {
          if (e instanceof StopError) throw e;
          console.warn('[FCA] translating a post failed', postId, e);
          await api(job, 'translated', { postId, articleError: `Skipped: ${String(e?.message || e)}`.slice(0, 900) }).catch(() => {});
        }
      };
    }

    if (first.url) {
      const { walk } = await walkPhotos(job, tabId, first.url, { count, requireArticle, pageName, onCreated, marks: cfg.walk });
      await api(job, 'finish', { walk });
      return;
    }

    const res = await readFeed(job, tabId, { count, requireArticle, pageName, onCreated });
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
    if (tr.tabId) await chrome.tabs.remove(tr.tabId).catch(() => {});
    if (appTabId) await chrome.tabs.update(appTabId, { active: true }).catch(() => {});
  }
}

// ─── Videos on Google Flow ──────────────────────────────────────
// Makes the queued videos one by one in a Google Flow tab of this Chrome, in the Flow account the
// user is logged in to. It never logs in or switches accounts: out of credits = the run ends and
// the user logs in to another account in Flow, then starts again from the app.

const FLOW_HOME = 'https://flow.google.com/';
const VIDEO_TIMEOUT_MS = 8 * 60_000;
let runningVideoRun = null;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'start-video') return false;
  const run = msg.run;
  if (!run?.runId || !run?.token || !run?.apiBase) {
    sendResponse({ error: 'Invalid video run request' });
    return false;
  }
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api$/.test(run.apiBase)) {
    sendResponse({ error: 'The app must run on localhost' });
    return false;
  }
  if (runningVideoRun) {
    sendResponse({ error: 'Videos are already being made in this browser' });
    return false;
  }
  runningVideoRun = run.runId;
  sendResponse({ ok: true });
  runVideos(run).finally(() => {
    runningVideoRun = null;
  });
  return false;
});

async function videoApi(run, path, payload) {
  const isForm = payload instanceof FormData;
  const res = await fetch(`${run.apiBase}/ext/videos/${run.runId}/${path}`, {
    method: 'POST',
    headers: { 'X-Run-Token': run.token, ...(isForm ? {} : { 'Content-Type': 'application/json' }) },
    body: isForm ? payload : JSON.stringify(payload ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 409 && /RUN_NOT_ACTIVE|VIDEO_NOT_IN_RUN/.test(data?.error?.code || '')) throw new StopError(data?.error?.message || 'Stopped');
  if (!res.ok) throw new Error(data?.error?.message || `App returned HTTP ${res.status}`);
  return data;
}

async function flowCall(tabId, fn, arg) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['flow.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (name, a) => window.__fcaFlow[name](a),
    args: [fn, arg ?? {}],
  });
  if (!res) throw new Error('Could not reach the Google Flow tab');
  return res.result;
}

/**
 * Makes the page's file picker hand its <input> over instead of opening the Windows "Open" dialog,
 * while the extension uploads (only when it sets data-fca-catch-picker on the page).
 */
function catchFilePicker(tabId) {
  return chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: () => {
      if (window.__fcaPickerPatched) return;
      window.__fcaPickerPatched = true;
      const catching = () => document.documentElement.dataset.fcaCatchPicker === '1';
      const hand = (input) => {
        input.dataset.fcaPicker = '1';
        if (!input.isConnected) {
          input.style.display = 'none';
          document.body.appendChild(input);
        }
      };
      const click = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        if (this.type === 'file' && catching()) return hand(this);
        return click.call(this);
      };
      const showPicker = HTMLInputElement.prototype.showPicker;
      if (showPicker) {
        HTMLInputElement.prototype.showPicker = function () {
          if (this.type === 'file' && catching()) return hand(this);
          return showPicker.call(this);
        };
      }
    },
  });
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** The finished video: read in the Flow page first, else fetched here (Google file addresses). */
async function downloadVideo(tabId, src) {
  const inPage = await flowCall(tabId, 'readVideo', { src });
  if (inPage?.b64) return base64ToBlob(inPage.b64, inPage.mime || 'video/mp4');
  if (src.startsWith('blob:')) throw new Error(`Could not read the video from Flow (${inPage?.error || 'unknown error'})`);
  const res = await fetch(src, { credentials: 'include' });
  if (!res.ok) throw new Error(`Could not download the video from Flow (HTTP ${res.status})`);
  return res.blob();
}

/** Shows what is happening, in the app (run message) and on the Flow page. */
async function step(run, tabId, text) {
  if (run.tag && !text.startsWith(run.tag)) text = run.tag + text;
  console.log('[FCA video]', text);
  await videoApi(run, 'ping', { step: text }).catch((err) => {
    if (err instanceof StopError) throw err;
  });
  if (tabId) await flowCall(tabId, 'say', { text }).catch(() => {});
}

/**
 * Clicks Download → original size on the new video in Flow, catches the download Chrome starts and
 * reads its file (the file also stays in your Downloads folder).
 */
let downloadLock = Promise.resolve();
/** Downloads through Flow's menu, one worker at a time (Chrome's download events do not say which tab). */
function downloadFromMenu(tabId) {
  const mine = downloadLock.then(() => downloadFromMenuNow(tabId));
  downloadLock = mine.catch(() => {});
  return mine;
}

async function downloadFromMenuNow(tabId) {
  // The menu shows best in the window you look at
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  await chrome.tabs.update(tabId, { active: true }).catch(() => {});
  await sleep(800);
  let created;
  const caught = new Promise((resolve) => {
    created = (item) => {
      const url = item.finalUrl || item.url || '';
      if (/^(blob:|data:)|google|googleusercontent|googleapis/.test(url)) resolve(item);
    };
    chrome.downloads.onCreated.addListener(created);
  });
  try {
    const r = await flowCall(tabId, 'startDownload');
    if (!r?.ok) throw new Error(r?.error || 'Could not click Download in Flow');
    const item = await Promise.race([caught, sleep(45000).then(() => null)]);
    if (!item) throw new Error('Flow did not start the download of the video');
    const url = item.finalUrl || item.url;
    if (url.startsWith('blob:')) {
      const inPage = await flowCall(tabId, 'readVideo', { src: url });
      if (inPage?.b64) return base64ToBlob(inPage.b64, inPage.mime || 'video/mp4');
      throw new Error(`Could not read the downloaded video (${inPage?.error || 'unknown error'})`);
    }
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`Could not read the downloaded video (HTTP ${res.status})`);
    return await res.blob();
  } finally {
    chrome.downloads.onCreated.removeListener(created);
  }
}

const OUT_OF_CREDITS = 'Out of Flow credits. Log in to another Google account in Flow (in this Chrome), then click Start again in the app.';

/** Out of credits: a Windows notification and a red banner on the Flow page, so it is not missed. */
async function alertNoCredits(tabId) {
  chrome.notifications?.create(`fca-credits-${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icon128.png'),
    title: 'Google Flow: out of credits',
    message: 'Video making stopped. The unfinished videos are back in the queue. Switch to an account with credits, then press Start again.',
    priority: 2,
    requireInteraction: true,
  }, () => void chrome.runtime.lastError);
  if (tabId) await flowCall(tabId, 'say', { text: 'OUT OF CREDITS: video making stopped. Switch account, then press Start again in the app.', alert: true }).catch(() => {});
}

/** Downloads the finished video from Flow and sends it to the app, for this post only. */
async function saveVideo(run, tabId, next, src) {
  await step(run, tabId, 'Video ready: downloading it from Flow…');
  await sleep(2000);
  let blob = null;
  if (src) blob = await downloadVideo(tabId, src).catch(() => null);
  if (!blob || blob.size < 10_000) blob = await downloadFromMenu(tabId).catch(() => null);
  if (!blob || blob.size < 10_000) {
    // The video is made (credits spent): reload its project and try once more before giving up
    await step(run, tabId, 'Download did not start: reloading the Flow project and trying again…');
    const here = await chrome.tabs.get(tabId).catch(() => null);
    if (here?.url) await loadUrl(tabId, here.url);
    await sleep(between(4000, 5500));
    await flowCall(tabId, 'gridSettled').catch(() => null);
    const f = await flowCall(tabId, 'findVideo').catch(() => null);
    if (f?.src) blob = await downloadVideo(tabId, f.src).catch(() => null);
    if ((!blob || blob.size < 10_000) && f?.status === 'done') blob = await downloadFromMenu(tabId);
    if (!blob) throw new Error('Could not download the finished video from Flow');
  }
  if (/^image\//.test(blob.type || '')) throw new Error('Flow gave back a picture, not a video');
  await step(run, tabId, 'Sending the video to the app…');
  const form = new FormData();
  form.append('video', blob, `flow-${next.videoId}.${(blob.type.split('/')[1] || 'mp4').replace('quicktime', 'mov')}`);
  const saved = await videoApi(run, `videos/${next.videoId}/file`, form);
  return { ok: !saved?.duplicate };
}

/**
 * Retry of a video tried before: open the Flow project of that try. One project holds one post, so a
 * video found there is this post's video: take it (no new credits). Returns null when there is none.
 */
async function recoverVideo(run, tabId, next) {
  if (!next.flowUrl) return null;
  try {
    await step(run, tabId, 'Looking for the video in the Flow project of the earlier try…');
    await loadUrl(tabId, next.flowUrl);
    await sleep(between(4000, 5500));
    const st = await flowCall(tabId, 'state');
    if (st.loggedOut || !st.inProject) return null;
    await flowCall(tabId, 'gridSettled');
    const end = Date.now() + VIDEO_TIMEOUT_MS;
    while (Date.now() < end) {
      const f = await flowCall(tabId, 'findVideo');
      if (f?.status === 'done') return await saveVideo(run, tabId, next, f.src);
      if (f?.status !== 'working') return null;
      await step(run, tabId, 'Flow is still making the video of the earlier try…');
      await sleep(15000);
    }
  } catch (err) {
    if (err instanceof StopError) throw err;
    console.warn('[FCA] could not take the video of the earlier try', err);
  }
  return null;
}

/** A new, empty Flow project for one post (so its video can never be mixed up with another post's). */
async function openNewProject(run, tabId) {
  await step(run, tabId, 'Creating a new Flow project for this post…');
  await loadUrl(tabId, run.flowHome || (await flowHome()));
  await sleep(between(3000, 4500));
  const st = await flowCall(tabId, 'state');
  if (st.loggedOut) return { stop: 'Google Flow asked to log in. Log in to Flow in this Chrome, then click Start again.', requeue: true };
  const p = await flowCall(tabId, 'newProject');
  if (!p?.ok) throw new Error(p?.error || 'Could not open a new Flow project');
  await sleep(between(2000, 3500));
  const framed = await flowCall(tabId, 'setMode', { mode: 'video', aspect: '9:16' }).catch(() => null);
  if (framed?.aspectError) await step(run, tabId, framed.aspectError);
  const settings = await flowCall(tabId, 'checkSettings');
  if (!settings?.ok) return { stop: settings?.error || 'Check the video settings in Flow', requeue: true };
  return null;
}

/** One video, in its own project: upload the image, prompt, add the image, check settings, create, wait, send back. */
async function makeVideo(run, tabId, next) {
  const recovered = await recoverVideo(run, tabId, next);
  if (recovered) return recovered;
  const opened = await openNewProject(run, tabId);
  if (opened) return opened;

  const origin = run.apiBase.replace(/\/api$/, '');
  const imgRes = await fetch(`${origin}${next.image.url}`);
  if (!imgRes.ok) throw new Error(`Could not read the image from the app (HTTP ${imgRes.status})`);
  const b64 = await blobToBase64(await imgRes.blob());

  await step(run, tabId, 'Uploading the image to Flow…');
  await catchFilePicker(tabId);
  let r = await flowCall(tabId, 'uploadImage', { b64, name: next.image.name, mime: next.image.mimeType });
  if (r?.refused) {
    // Google's content rules (violence, sensitive content…): skip this post
    await videoApi(run, `videos/${next.videoId}/failed`, { error: `Flow refused this image: ${r.error}` });
    return { ok: false, refused: true };
  }
  if (!r?.ok) throw new Error(r?.error || 'Upload to Flow failed');
  await sleep(between(1200, 2200));

  await step(run, tabId, 'Typing the prompt…');
  r = await flowCall(tabId, 'setPrompt', { text: next.prompt });
  if (!r?.ok) throw new Error(r?.error || 'Could not type the prompt');
  await sleep(between(800, 1500));
  await step(run, tabId, 'Adding the image to the prompt…');

  r = await flowCall(tabId, 'addToPrompt', { name: next.image.name });
  if (!r?.ok) throw new Error(r?.error || 'Could not add the image to the prompt');
  await sleep(between(800, 1500));

  // Adding the image may redraw the prompt bar: make sure the prompt is still there
  r = await flowCall(tabId, 'setPrompt', { text: next.prompt });
  if (!r?.ok) throw new Error(r?.error || 'Could not type the prompt');

  const settings = await flowCall(tabId, 'checkSettings');
  if (!settings?.ok) return { stop: settings?.error || 'Check the video settings in Flow', requeue: true };

  await flowCall(tabId, 'gridSettled');
  await step(run, tabId, 'Clicking Create…');
  const before = await flowCall(tabId, 'snapshot');
  r = await flowCall(tabId, 'submit');
  if (r?.credits) return { stop: OUT_OF_CREDITS, requeue: true };
  if (!r?.ok) throw new Error(r?.error || 'Could not click Create in Flow');
  // Never clicked twice (credits): if Flow shows nothing yet, the person may press the arrow; we keep watching
  if (r.started === false) await step(run, tabId, 'Flow has not shown the new video yet: if nothing is being made, press the arrow yourself (once)…');
  // Remember this post's project: Retry looks there first
  const here = await flowCall(tabId, 'state').catch(() => null);
  if (here?.inProject) await videoApi(run, `videos/${next.videoId}/flow`, { url: here.url }).catch((err) => {
    if (err instanceof StopError) throw err;
  });

  const end = Date.now() + VIDEO_TIMEOUT_MS;
  let lastPing = Date.now();
  while (Date.now() < end) {
    await sleep(5000);
    const p = await flowCall(tabId, 'poll', { before });
    if (p.status === 'done') return saveVideo(run, tabId, next, p.src);
    if (p.status === 'failed') {
      const error = p.refused ? `Flow refused this image: ${p.reason}` : `Flow could not make this video: ${p.reason}`;
      await videoApi(run, `videos/${next.videoId}/failed`, { error });
      return { ok: false, refused: p.refused };
    }
    if (p.status === 'credits') return { stop: OUT_OF_CREDITS, requeue: true };
    if (Date.now() - lastPing > 30_000) {
      await step(run, tabId, `Flow is making the video${p.progress != null ? ` (${p.progress}%)` : p.cards != null ? ` (new card not seen yet: ${p.cards} on the page)` : ''}…`);
      lastPing = Date.now();
    }
  }
  throw new Error('Flow did not finish the video within 8 minutes. Click Retry: it first looks for the video in the same Flow project (no new credits).');
}

const OWN_TABS_KEY = 'fcaOwnFlowTabs';

/** Flow tabs the extension opened itself (their account may be an old one: never follow them). */
async function ownFlowTabs() {
  const r = await chrome.storage.session.get(OWN_TABS_KEY).catch(() => ({}));
  return new Set(r?.[OWN_TABS_KEY] || []);
}
async function markOwnFlowTab(tabId) {
  const own = await ownFlowTabs();
  own.add(tabId);
  await chrome.storage.session.set({ [OWN_TABS_KEY]: [...own].slice(-20) }).catch(() => {});
}

/**
 * Flow's home page in the Google account you use for Flow: the one of the Flow tab YOU looked at last
 * (flow.google.com/u/6/... = the 7th signed-in account), not a tab the extension opened; else the
 * default account. Chosen once when a run starts.
 */
async function flowHome() {
  const tabs = await chrome.tabs.query({ url: 'https://flow.google.com/*' }).catch(() => []);
  const own = await ownFlowTabs();
  tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const mine = tabs.filter((t) => !own.has(t.id));
  for (const t of mine.length ? mine : tabs) {
    const m = (t.url || '').match(/^https:\/\/flow\.google\.com\/u\/(\d+)\//);
    if (m) return `${FLOW_HOME}u/${m[1]}/`;
    if (mine.length) return FLOW_HOME; // your last Flow tab is on the default account
  }
  return FLOW_HOME;
}

/**
 * Makes the queued videos. With parallel = 2 or 3, as many workers run side by side, each in its own
 * Flow window and project (the app hands each video to one worker only). The run ends once all are done.
 */
async function runVideos(run, { ownWindow = false } = {}) {
  const workers = Math.min(3, Math.max(1, Number(run.parallel) || 1));
  const shared = { stop: null, tabs: new Set() };
  let error = null;
  let closeTabs = false;
  try {
    // The account of the run: the one of your last Flow tab, fixed now (opening an older project of
    // another account for Retry must not switch the account used for new videos)
    run.flowHome = await flowHome();
    const jobs = [];
    for (let i = 0; i < workers; i++) {
      // Started a little apart: Flow does not get several new projects in the same second
      if (i) await sleep(between(15000, 25000));
      if (shared.stop) break;
      jobs.push(videoWorker(run, { index: i + 1, workers, ownWindow: ownWindow || workers > 1, shared }));
    }
    const results = await Promise.all(jobs);
    error = shared.stop || results.find((r) => r) || null;
    // All done (or stopped from the app): close the run's Flow tabs. After an error they stay open, so
    // you can see what happened
    if (!error) closeTabs = true;
  } catch (err) {
    if (err instanceof StopError) {
      closeTabs = true;
      return;
    }
    console.error('[FCA] video run failed', err);
    error = String(err?.message || err).slice(0, 900);
  } finally {
    await videoApi(run, 'finish', { error }).catch(() => {});
    if (closeTabs) {
      await sleep(3000);
      for (const id of shared.tabs) await chrome.tabs.remove(id).catch(() => {});
    }
  }
}

/** One worker: its own Flow tab, takes the next video until none is left. Returns its error, if any. */
async function videoWorker(run, { index, workers, ownWindow, shared }) {
  let tabId;
  const tag = workers > 1 ? `[${index}/${workers}] ` : '';
  const say = (text) => step(run, tabId, tag + text);
  try {
    const openTab = async () => {
      if (ownWindow) {
        // Its own window, so every Flow page stays visible and keeps working (hidden tabs get slowed down)
        const win = await chrome.windows.create({ url: run.flowHome, focused: index === 1, state: 'normal', width: 1280, height: 900, left: (index - 1) * 60, top: (index - 1) * 60 });
        tabId = win.tabs[0].id;
      } else {
        const tab = await chrome.tabs.create({ url: run.flowHome, active: true });
        tabId = tab.id;
      }
      await markOwnFlowTab(tabId);
      shared.tabs.add(tabId);
      await loadUrl(tabId);
      await sleep(between(3500, 5000));
    };
    await openTab();
    let reopened = 0;

    await say(`Opening Google Flow (account ${(run.flowHome.match(/\/u\/(\d+)\//) || [])[1] ?? 'default'})…`);
    const st = await flowCall(tabId, 'state');
    if (st.loggedOut) {
      shared.stop = shared.stop || 'Google Flow asked to log in. Log in to Flow in this Chrome, then click Start again.';
      return null;
    }

    let errorsInARow = 0;
    for (;;) {
      // Another worker hit a stop (no credits, logged out): finish here too
      if (shared.stop) return null;
      const next = await videoApi(run, 'next');
      if (next.done) return null;
      if (next.wait) {
        // The collection is still going: wait for its next post
        await say('Waiting for the next collected post…');
        await sleep(15000);
        continue;
      }
      try {
        await say('Reading the post image…');
        const out = await makeVideo({ ...run, tag }, tabId, next);
        if (out.stop) {
          if (out.requeue) await videoApi(run, `videos/${next.videoId}/failed`, { error: out.stop, requeue: true });
          if (out.stop === OUT_OF_CREDITS && !shared.creditsAlerted) {
            shared.creditsAlerted = true;
            await alertNoCredits(tabId);
            // Stop everything now: close the run's Flow tabs (a video still being made is put back in
            // the queue with its project, so the next run takes it from there without new credits)
            shared.stop = out.stop;
            await sleep(2500);
            for (const id of shared.tabs) await chrome.tabs.remove(id).catch(() => {});
          }
          shared.stop = shared.stop || out.stop;
          return null;
        }
        errorsInARow = 0;
        if (out.refused) await say('Flow refused that image (content rules): skipped it.');
      } catch (err) {
        if (err instanceof StopError) throw err;
        const message = String(err?.message || err).slice(0, 900);
        // The Flow tab was closed (or reloaded away): not the video's fault. Put it back in the queue
        // and go on in a new Flow tab
        const tabGone = /No tab with id|Frame with ID \d+ was removed|Could not reach the Google Flow tab|tab was closed/i.test(message) || !(await chrome.tabs.get(tabId).catch(() => null));
        if (tabGone && shared.stop) {
          await videoApi(run, `videos/${next.videoId}/failed`, { error: shared.stop, requeue: true, keepFlow: true }).catch(() => {});
          return null;
        }
        if (tabGone && reopened < 5) {
          reopened++;
          console.warn('[FCA] Flow tab gone, reopening', message);
          await videoApi(run, `videos/${next.videoId}/failed`, { error: 'The Flow tab was closed', requeue: true, keepFlow: true }).catch(() => {});
          await openTab();
          await say('The Flow tab was closed: opened it again, going on…');
          continue;
        }
        console.warn('[FCA] video failed', next.videoId, err);
        await videoApi(run, `videos/${next.videoId}/failed`, { error: message }).catch(() => {});
        if (++errorsInARow >= 3) return `${tag}Stopped after 3 failures in a row. Last one: ${message}`;
      }
      await sleep(between(2500, 5000));
    }
  } catch (err) {
    if (err instanceof StopError) throw err;
    console.error('[FCA] video worker failed', err);
    return tag + String(err?.message || err).slice(0, 900);
  }
}

// ─── Meta Business Suite: fill the bulk tools (the user checks and posts) ───────────────────────

let fillingMeta = false;

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'fill-meta') return false;
  const jobs = Array.isArray(msg.jobs) ? msg.jobs : [];
  const valid = (job) => job && /^\d{5,25}$/.test(job.assetId || '') && ['photo', 'video'].includes(job.kind) && Array.isArray(job.rows) && job.rows.length > 0;
  if (!jobs.length || !jobs.every(valid)) {
    sendResponse({ error: 'Invalid Business Suite request' });
    return false;
  }
  if (fillingMeta) {
    sendResponse({ error: 'Business Suite is already being filled in this browser' });
    return false;
  }
  fillingMeta = true;
  sendResponse({ ok: true });
  (async () => {
    // One Page after the other, each in its own tab
    for (const job of jobs) await fillMeta(job).catch((err) => console.warn('[FCA meta]', err));
  })().finally(() => {
    fillingMeta = false;
  });
  return false;
});

async function metaCall(tabId, fn, arg) {
  // Each step gets its own label so an error says where it happened
  await chrome.scripting.executeScript({ target: { tabId }, files: ['meta.js'] }).catch((err) => {
    throw new Error(`loading meta.js (${fn}): ${err?.message || err}`);
  });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (name, a) => window.__fcaMeta[name](a),
    args: [fn, arg ?? {}],
  }).catch((err) => {
    throw new Error(`${fn}: ${err?.message || err}`);
  });
  if (!res) throw new Error('Could not reach the Business Suite tab');
  return res.result;
}

const say = (s) => (s === 'ok' ? null : s);

/** Opens the Page's bulk tool and fills it: photos row by row, or all videos at once. */
async function fillMeta(job) {
  const url = job.kind === 'video'
    ? `https://business.facebook.com/latest/bulk_upload_composer?asset_id=${job.assetId}`
    : `https://business.facebook.com/latest/bulk_post_composer/?asset_id=${job.assetId}`;
  const tab = await chrome.tabs.create({ url, active: true });
  await loadUrl(tab.id);
  await sleep(2500);
  const notes = [];
  const rows = job.rows.map((r) => ({ at: r.at, comment: r.comment, status: '', problem: false }));
  // The panel shows each step, so a stop is visible on the page
  const progress = (text) => metaCall(tab.id, 'showPanel', { title: text, rows, notes }).catch(() => undefined);
  try {
  await progress('Waiting for the bulk page to load…');
  const ready = await metaCall(tab.id, 'waitReady');
  if (!ready?.ok) {
    notes.push({ ok: false, text: 'The bulk page did not load: is this browser logged in to the Facebook account that manages this Page?' });
  } else {
    await catchFilePicker(tab.id);
    if (job.kind === 'photo') {
      await progress(`Making ${job.rows.length} row(s)…`);
      const count = await metaCall(tab.id, 'setRowCount', { n: job.rows.length });
      if (count.rows !== job.rows.length) notes.push({ ok: false, text: `The table has ${count.rows} rows instead of ${job.rows.length}` });
      for (let i = 0; i < job.rows.length && i < count.rows; i++) {
        await progress(`Filling row ${i + 1} of ${job.rows.length}…`);
        const r = await metaCall(tab.id, 'fillPostRow', { index: i, ...job.rows[i] });
        const problems = [say(r.media) && `photo: ${r.media}`, say(r.caption) && `caption: ${r.caption}`, say(r.time) && `time: ${r.time}`, r.error].filter(Boolean);
        rows[i].status = problems.length ? problems.join(' · ') : '✓ filled';
        rows[i].problem = problems.length > 0;
      }
    } else {
      await progress(`Adding ${job.rows.length} video(s)…`);
      const added = await metaCall(tab.id, 'addVideos', { files: job.rows.map((r) => r.media) });
      notes.push(added.ok ? { ok: true, text: `✓ ${job.rows.length} video(s) added` } : { ok: false, text: `Videos not added (${added.error}): add them by hand.` });
      if (added.ok) {
        for (let i = 0; i < job.rows.length; i++) {
          const r = await metaCall(tab.id, 'fillVideoRow', { index: i, caption: job.rows[i].caption, at: job.rows[i].at });
          const problems = [say(r.caption) && `description: ${r.caption}`, say(r.time) && `time: ${r.time}`].filter(Boolean);
          rows[i].status = problems.length ? problems.join(' · ') : '✓ filled';
          rows[i].problem = problems.length > 0;
        }
      }
    }
  }
  } catch (err) {
    console.warn('[FCA meta]', err);
    notes.push({ ok: false, text: `Stopped: ${err?.message || err}` });
  }
  const title = job.kind === 'photo'
    ? 'Check each row, then press “Đăng”. Back in the app, press “I posted them”. Once each post is live, add its comment.'
    : 'Check each video and its time, then press “Đăng”. Back in the app, press “I posted them”. Once each post is live, add its comment.';
  await metaCall(tab.id, 'showPanel', { title, rows, notes });
}

// ─── Gemini queue: fill gemini.google.com (the user presses send and "Save to app") ─────────────

const GEMINI_ORIGIN = 'https://gemini.google.com';
let geminiAppTabId = null;

async function geminiCall(tabId, fn, arg) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['gemini.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (name, a) => window.__fcaGemini[name](a),
    args: [fn, arg ?? {}],
  });
  if (!res) throw new Error('Could not reach the Gemini tab');
  return res.result;
}

/** The Gemini tab already open (keeps its /u/N account), or a new one. Opens a fresh chat. */
async function geminiTab() {
  const tabs = await chrome.tabs.query({ url: `${GEMINI_ORIGIN}/*` });
  const tab = tabs.find((t) => t.active) || tabs[0];
  const account = tab ? /^https:\/\/gemini\.google\.com\/(u\/\d+\/)/.exec(tab.url || '')?.[1] || '' : '';
  const url = `${GEMINI_ORIGIN}/${account}app`;
  if (!tab) {
    const created = await chrome.tabs.create({ url, active: true });
    await loadUrl(created.id);
    return created.id;
  }
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  await loadUrl(tab.id, url);
  return tab.id;
}

async function geminiTabIfOpen() {
  const tabs = await chrome.tabs.query({ url: `${GEMINI_ORIGIN}/*` });
  return (tabs.find((t) => t.active) || tabs[0])?.id ?? null;
}

/**
 * The app tab with the Gemini queue page. Chrome stops this worker when idle (while Gemini draws),
 * so the tab id is kept in session storage, and looked up again if that tab is gone.
 */
async function geminiAppTab() {
  if (!geminiAppTabId) geminiAppTabId = (await chrome.storage.session.get('geminiAppTabId')).geminiAppTabId ?? null;
  if (geminiAppTabId) {
    const tab = await chrome.tabs.get(geminiAppTabId).catch(() => null);
    if (tab && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(tab.url || '')) return tab.id;
  }
  // Any tab of the app will do (every page saves); prefer the Gemini queue page
  const tabs = await chrome.tabs.query({ url: ['http://localhost/*', 'http://127.0.0.1/*'] });
  const tab = tabs.find((t) => /^\/gemini/.test(new URL(t.url).pathname)) || tabs[0];
  geminiAppTabId = tab?.id ?? null;
  if (geminiAppTabId) await chrome.storage.session.set({ geminiAppTabId });
  return geminiAppTabId;
}

// ─── Image queue on Google Flow (image mode): the extension fills, YOU press the arrow ──────────

async function flowImageTabIfOpen() {
  const tabs = await chrome.tabs.query({ url: ['https://flow.google.com/*', 'https://labs.google/*'] });
  return (tabs.find((t) => /\/project\//.test(t.url || '') && t.active) || tabs.find((t) => /\/project\//.test(t.url || '')))?.id ?? null;
}

/** A Flow project tab: the open one (keeps its /u/N account), or a new project. */
async function flowImageTab() {
  let id = await flowImageTabIfOpen();
  if (!id) {
    const tabs = await chrome.tabs.query({ url: ['https://flow.google.com/*', 'https://labs.google/*'] });
    const account = /^https:\/\/flow\.google\.com\/(u\/\d+\/)/.exec(tabs[0]?.url || '')?.[1] || '';
    const tab = tabs[0] ? await chrome.tabs.update(tabs[0].id, { url: `https://flow.google.com/${account}` }) : await chrome.tabs.create({ url: 'https://flow.google.com/', active: true });
    await loadUrl(tab.id);
    await sleep(2500);
    const st = await flowCall(tab.id, 'state');
    if (st?.loggedOut) throw new Error('Log in to Google Flow in this browser first');
    if (!st?.inProject) await flowCall(tab.id, 'newProject');
    for (let i = 0; i < 20; i++) {
      await sleep(1000);
      if ((await flowCall(tab.id, 'state').catch(() => null))?.inProject) break;
    }
    id = tab.id;
  }
  const tab = await chrome.tabs.update(id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  return id;
}

/** Puts one queued image + its prompt into Flow (image mode, x1) and shows the panel. Never presses Create. */
async function fillFlowImage(item) {
  const id = await flowImageTab();
  await geminiCall(id, 'status', { text: 'Filling Flow…', done: true });
  const problems = [];
  const mode = await flowCall(id, 'setMode', { mode: 'image', aspect: '1:1' });
  if (mode?.aspectError) problems.push(mode.aspectError);
  if (!mode?.ok) problems.push(`Image mode: ${mode?.error || 'not set'}. Choose “Hình ảnh” x1 yourself.`);
  const say = (text) => geminiCall(id, 'status', { text, done: true }).catch(() => {});
  // Flow keeps the last picture in the prompt bar: take it out, or the new one is never added
  const cleared = await flowCall(id, 'clearPromptImages').catch(() => null);
  if (cleared && !cleared.ok) problems.push('The previous image is still in the prompt: remove it (x), then add the new one with the + of the prompt box.');
  await catchFilePicker(id);
  const mime = /data:([^;]+)/.exec(item.dataUrl)?.[1] || 'image/png';
  const b64 = item.dataUrl.split(',')[1];
  // Best: paste the picture straight into the prompt (no need to find it in the project grid)
  await say('Attaching the image to the prompt…');
  const pasted = await flowCall(id, 'pasteImage', { b64, name: item.name, mime }).catch(() => null);
  const upload = () => flowCall(id, 'uploadImage', { b64, name: item.name, mime });
  let up = pasted?.ok ? { ok: true, attached: true } : pasted?.uploaded ? { ok: true } : null;
  if (!up) {
    await say('Uploading the image…');
    up = await upload();
  }
  if (!up?.ok && !up?.refused) {
    // Image mode may not offer the upload: upload in video mode (it works there), then back to image mode
    await say('Uploading again (through video mode)…');
    await flowCall(id, 'setMode', { mode: 'video' }).catch(() => null);
    await sleep(800);
    await catchFilePicker(id);
    const again = await upload();
    await flowCall(id, 'setMode', { mode: 'image', aspect: '1:1' }).catch(() => null);
    await sleep(800);
    if (again?.ok || again?.refused) up = again;
  }
  await say('Typing the prompt…');
  if (up?.refused) problems.push(`Flow refused the image: ${up.error}. Press Skip.`);
  else if (!up?.ok) problems.push(`The image was not uploaded (${up?.error || 'unknown'}): press Copy image, then Ctrl+V in the prompt box.`);
  await sleep(1200);
  let p = await flowCall(id, 'setPrompt', { text: item.prompt });
  if (up?.ok && !up.attached) {
    const add = await flowCall(id, 'addToPrompt', { name: item.name });
    if (!add?.ok) problems.push('The image was not added to the prompt: add it with the + of the prompt box.');
    await sleep(800);
    p = await flowCall(id, 'setPrompt', { text: item.prompt });
  }
  if (up?.attached && !(await flowCall(id, 'promptHasImage').catch(() => true))) problems.push('The image fell out of the prompt: press Copy image, then Ctrl+V in the prompt box.');
  if (!p?.ok) problems.push('The prompt was not typed: copy it from the app.');
  await sleep(1500); // let the uploaded picture settle before remembering what is on the page
  return geminiCall(id, 'flowReady', { itemId: item.itemId, dataUrl: item.dataUrl, name: item.name, left: item.left, country: item.country, problems });
}

/**
 * Batch: uploads every queued image into the Flow project (image mode 1:1), one after the other.
 * You then add each to the prompt and make the pictures yourself; "Save all" on the panel matches
 * each new picture to its original and hands them to the app. Never presses Create.
 */
async function fillFlowBatch(items) {
  const id = await flowImageTab();
  const say = (text) => geminiCall(id, 'status', { text, done: true }).catch(() => {});
  await geminiCall(id, 'batchStart', { items });
  const mode = await flowCall(id, 'setMode', { mode: 'image', aspect: '1:1' }).catch(() => null);
  const failed = [];
  for (const [i, item] of items.entries()) {
    await say(`Uploading image ${i + 1} of ${items.length}…`);
    const mime = /data:([^;]+)/.exec(item.dataUrl)?.[1] || 'image/jpeg';
    const b64 = item.dataUrl.split(',')[1];
    const name = item.name;
    await catchFilePicker(id);
    let up = await flowCall(id, 'uploadImage', { b64, name, mime }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
    if (!up?.ok && !up?.refused) {
      // Image mode may not offer the upload: upload in video mode, then back to image mode
      await flowCall(id, 'setMode', { mode: 'video' }).catch(() => null);
      await sleep(800);
      await catchFilePicker(id);
      up = await flowCall(id, 'uploadImage', { b64, name, mime }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
      await flowCall(id, 'setMode', { mode: 'image', aspect: '1:1' }).catch(() => null);
      await sleep(800);
    }
    if (!up?.ok) failed.push({ index: i + 1, error: up?.error || 'not uploaded' });
  }
  await sleep(1500);
  return geminiCall(id, 'batchReady', { failed, aspectError: mode?.aspectError || null });
}

let lastImageTool = null;
async function imageTool() {
  if (!lastImageTool) lastImageTool = (await chrome.storage.session.get('imageTool')).imageTool || 'flow';
  return lastImageTool;
}
function setImageTool(tool) {
  lastImageTool = tool;
  chrome.storage.session.set({ imageTool: tool }).catch(() => {});
}

const fromApp = (sender) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(sender?.tab?.url || sender?.url || '');
const fromGemini = (sender) => /^https:\/\/(gemini\.google\.com|flow\.google\.com|labs\.google)\//.test(sender?.tab?.url || '');

function handleGeminiMsg(msg, sender, sendResponse) {
  // From the app (bridge.js): put this image + prompt into Gemini, or show a message there
  if (msg?.type === 'fill-gemini' && fromApp(sender)) {
    // Which tool: as asked; otherwise the one the queue was last run on (Flow by default)
    if (msg.tool === 'flow' || msg.tool === 'gemini') setImageTool(msg.tool);
    else {
      imageTool().then((tool) => handleGeminiMsg({ ...msg, tool }, sender, sendResponse));
      return true;
    }
    geminiAppTabId = sender.tab?.id ?? geminiAppTabId;
    if (geminiAppTabId) chrome.storage.session.set({ geminiAppTabId }).catch(() => {});
    const item = msg.item;
    if (Array.isArray(msg.batch)) {
      const items = msg.batch.filter((x) => x && typeof x.itemId === 'string' && /^data:image\//.test(x.dataUrl || ''));
      if (!items.length) {
        sendResponse({ error: 'No image to send' });
        return false;
      }
      // Answer at once: the uploads take a while and show their progress on the Flow panel
      fillFlowBatch(items).catch((err) =>
        flowImageTabIfOpen().then((id) => id && geminiCall(id, 'status', { text: `Stopped: ${err?.message || err}`, error: true, done: true })).catch(() => {}),
      );
      sendResponse({ ok: true, image: 'ok' });
      return false;
    }
    if (msg.status) {
      (msg.tool === 'flow' ? flowImageTabIfOpen() : geminiTabIfOpen())
        .then((id) => (id ? geminiCall(id, 'status', msg.status) : null))
        .then(() => sendResponse({ ok: true }), (err) => sendResponse({ error: String(err?.message || err) }));
      return true;
    }
    if (!item || typeof item.itemId !== 'string' || !/^data:image\//.test(item.dataUrl || '') || typeof item.prompt !== 'string') {
      sendResponse({ error: 'Invalid Gemini request' });
      return false;
    }
    (msg.tool === 'flow'
      ? fillFlowImage(item)
      : (async () => {
          const tabId = await geminiTab();
          await sleep(1500);
          return geminiCall(tabId, 'fill', item);
        })()).then(
      (r) => sendResponse(r?.ok ? { ok: true, ...r } : { error: r?.error || 'Gemini was not filled' }),
      (err) => sendResponse({ error: String(err?.message || err) }),
    );
    return true;
  }

  // From the Gemini page: read a picture the page itself may not read (cross-origin)
  if (msg?.type === 'gemini-fetch' && fromGemini(sender)) {
    let url;
    try {
      url = new URL(msg.url);
    } catch {
      sendResponse({ error: 'Bad picture address' });
      return false;
    }
    if (url.protocol !== 'https:' || !/(\.googleusercontent\.com|\.google\.com|\.gstatic\.com|storage\.googleapis\.com|(^|\.)labs\.google)$/.test(url.hostname)) {
      sendResponse({ error: 'Unexpected picture address' });
      return false;
    }
    fetch(url.href, { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob.type.startsWith('image/')) throw new Error('Not a picture');
        return `data:${blob.type};base64,${await blobToBase64(blob)}`;
      })
      .then((dataUrl) => sendResponse({ dataUrl }), (err) => sendResponse({ error: String(err?.message || err) }));
    return true;
  }

  // From the Gemini panel (your click): hand the picture, or a skip, to the app tab
  if (['gemini-save', 'gemini-next', 'gemini-skip', 'gemini-saveall', 'gemini-batch-save'].includes(msg?.type) && fromGemini(sender)) {
    setImageTool(/^https:\/\/gemini\./.test(sender.tab?.url || '') ? 'gemini' : 'flow');
    if ((msg.type === 'gemini-save' || msg.type === 'gemini-next') && !/^data:image\//.test(msg.dataUrl || '')) {
      sendResponse({ error: 'Not a picture' });
      return false;
    }
    geminiAppTab()
      .then((appTab) => {
        if (!appTab) throw new Error('none');
        return chrome.tabs.sendMessage(appTab, { type: msg.type === 'gemini-save' ? 'gemini-result' : msg.type, itemId: msg.itemId, dataUrl: msg.dataUrl, results: Array.isArray(msg.results) ? msg.results.filter((r) => typeof r?.itemId === 'string' && /^data:image\//.test(r.dataUrl || '')) : undefined, tool: msg.tool === 'flow' ? 'flow' : 'gemini' });
      })
      .then(() => sendResponse({ ok: true }), () => sendResponse({ error: 'The app is not open: open it (localhost:5173) in this browser and keep it open' }));
    return true;
  }
  return false;
}
chrome.runtime.onMessage.addListener(handleGeminiMsg);
