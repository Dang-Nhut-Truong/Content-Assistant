// Injected into the Facebook tab that the extension opened for a collection run. It only reads
// what the page already shows to the logged-in user: post links, captions, images and links in
// the Page's own comments. It never logs in, never reads cookies and never clicks Like/Share/etc.
(() => {
  if (window.__fcaCollector) return;

  const MSG_SEL = '[data-ad-rendering-role="story_message"], [data-ad-preview="message"], [data-ad-comet-preview="message"]';
  const SEE_MORE = /^(see more|xem thêm|ver mais|ver más|näytä lisää|visa mer|voir plus|mehr ansehen|altro|lihat selengkapnya)$/i;
  const SKIP_LINK_HOSTS = /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch|messenger\.com|instagram\.com|giphy\.com|tenor\.com|whatsapp\.com)$/i;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Canonical post URL so the same post always maps to the same string. */
  function cleanPostUrl(href) {
    let u;
    try {
      u = new URL(href, location.origin);
    } catch {
      return null;
    }
    if (!/(^|\.)facebook\.com$/.test(u.hostname)) return null;
    const p = u.pathname;
    const base = 'https://www.facebook.com';
    if (/\/(posts|videos|reel)\/[^/]+/.test(p)) return base + p.replace(/\/$/, '');
    if (/^\/permalink\.php|^\/story\.php/.test(p) && u.searchParams.get('story_fbid')) {
      return `${base}${p}?story_fbid=${u.searchParams.get('story_fbid')}&id=${u.searchParams.get('id') ?? ''}`;
    }
    if (/^\/photo(\.php)?\/?$/.test(p) && u.searchParams.get('fbid')) return `${base}/photo/?fbid=${u.searchParams.get('fbid')}`;
    if (/\/photos\/[^/]+\/\d+/.test(p)) return base + p.replace(/\/$/, '');
    return null;
  }

  const rank = (url) => (/\/posts\/|story_fbid|permalink/.test(url) ? 0 : /\/videos\/|\/reel\//.test(url) ? 1 : 2);

  const isCommentArticle = (el) => {
    const art = el.closest('[role="article"]');
    return !!art && art.hasAttribute('aria-label');
  };

  /** Outermost role=article (or aria-posinset) that holds a post. */
  function postContainer(el) {
    const pos = el.closest('[aria-posinset]');
    if (pos) return pos;
    let art = el.closest('[role="article"]');
    if (!art) return null;
    for (let up = art.parentElement?.closest('[role="article"]'); up; up = up.parentElement?.closest('[role="article"]')) art = up;
    return art;
  }

  function postImages(root) {
    const out = [];
    for (const img of root.querySelectorAll('img')) {
      const src = img.currentSrc || img.src;
      if (!/^https:\/\/[^/]*(fbcdn\.net|fbsbx\.com)\//.test(src)) continue;
      if (isCommentArticle(img) && img.closest('[role="article"]') !== root) continue;
      if (img.closest(MSG_SEL)) continue; // emoji inside the caption
      const size = Math.max(img.naturalWidth || 0, Number(img.getAttribute('width')) || 0, img.clientWidth || 0);
      if (size < 180) continue;
      if (!out.includes(src)) out.push(src);
    }
    return out;
  }

  /** Caption text with emoji (rendered by Facebook as <img alt="😀">) and line breaks kept. */
  function readCaption(msg, { mutate }) {
    if (!msg) return '';
    const node = mutate ? msg : msg.cloneNode(true);
    node.querySelectorAll('img[alt]').forEach((img) => img.replaceWith(document.createTextNode(img.alt)));
    node.querySelectorAll('[role="button"]').forEach((b) => {
      if (SEE_MORE.test(b.textContent.trim()) || b.textContent.trim().length < 25) b.remove();
    });
    const text = mutate ? node.innerText : node.textContent;
    return text.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/…\s*$/, '').trim();
  }

  /** Clicks like a user would (some Facebook buttons ignore a bare .click()). */
  function press(el) {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  /** "See more" toggles inside a caption: role=button elements, or plain spans/divs whose own text is the label. */
  function seeMoreButtons(msg) {
    return [...msg.querySelectorAll('[role="button"], div, span')].filter((el) => {
      const t = el.textContent.trim();
      if (!SEE_MORE.test(t)) return false;
      // the innermost clickable element only
      return el.getAttribute('role') === 'button' || !el.querySelector('[role="button"]');
    });
  }

  /** Expands the full caption: clicks "See more" until it is gone (Facebook may truncate more than once). */
  async function expandCaption(getMsg) {
    for (let round = 0; round < 4; round++) {
      const msg = getMsg();
      if (!msg) return;
      const buttons = seeMoreButtons(msg);
      if (!buttons.length) return;
      const before = msg.textContent.length;
      press(buttons.find((b) => b.getAttribute('role') === 'button') ?? buttons[buttons.length - 1]);
      await waitFor(() => { const m = getMsg(); return m && (m.textContent.length > before + 5 || !seeMoreButtons(m).length); }, 3000);
      await sleep(300);
    }
  }

  const MORE_COMMENTS = /^(view more comments|view all comments|see more comments|xem thêm bình luận|xem tất cả bình luận|ver mais comentários|ver más comentarios|näytä lisää kommentteja|voir plus de commentaires|weitere kommentare anzeigen)/i;

  /** Loads more comments once or twice (the article link is sometimes not in the first ones shown). */
  async function expandComments(root) {
    for (let i = 0; i < 2; i++) {
      const btn = [...root.querySelectorAll('[role="button"], span')].find((el) => MORE_COMMENTS.test(el.textContent.trim()) && el.textContent.trim().length < 60);
      if (!btn) return;
      press(btn);
      await sleep(1800);
    }
  }

  function decodeLink(href) {
    try {
      let u = new URL(href, location.origin);
      if (/^l\.facebook\.com$|^lm\.facebook\.com$/.test(u.hostname) && u.searchParams.get('u')) u = new URL(u.searchParams.get('u'));
      if (!/^https?:$/.test(u.protocol) || SKIP_LINK_HOSTS.test(u.hostname)) return null;
      for (const k of [...u.searchParams.keys()]) if (/^(fbclid|utm_.*|mibextid)$/i.test(k)) u.searchParams.delete(k);
      return u.toString();
    } catch {
      return null;
    }
  }

  function pageName() {
    return document.title.replace(/^\(\d+\+?\)\s*/, '').split(/\s+\|\s+/)[0].trim();
  }

  // ─── Feed scanning ─────────────────────────────────────────

  const state = { items: new Map(), order: [], hovered: new WeakSet() };

  function harvest() {
    const containers = new Set();
    document.querySelectorAll(`[aria-posinset], ${MSG_SEL}`).forEach((el) => {
      const c = postContainer(el) || (el.matches('[aria-posinset]') ? el : null);
      if (c) containers.add(c);
    });
    for (const c of containers) {
      const links = [...c.querySelectorAll('a[href]')]
        .filter((a) => !(isCommentArticle(a) && a.closest('[role="article"]') !== c))
        .map((a) => cleanPostUrl(a.getAttribute('href')))
        .filter(Boolean)
        .sort((a, b) => rank(a) - rank(b));
      if (!links.length) {
        // Facebook fills the timestamp link's href only on hover: nudge the header links once
        if (!state.hovered.has(c)) {
          state.hovered.add(c);
          [...c.querySelectorAll('a[role="link"]')].slice(0, 8).forEach((a) => {
            for (const type of ['mouseover', 'mouseenter', 'focus']) a.dispatchEvent(new MouseEvent(type, { bubbles: true }));
          });
        }
        continue;
      }
      const url = links[0];
      const msg = [...c.querySelectorAll(MSG_SEL)].find((m) => !isCommentArticle(m) || m.closest('[role="article"]') === c);
      const caption = readCaption(msg, { mutate: false });
      const known = state.items.get(url);
      if (known) {
        if (caption.length > known.caption.length) known.caption = caption;
        continue;
      }
      state.items.set(url, { url, caption, images: postImages(c) });
      state.order.push(url);
    }
  }

  /** Expands truncated captions of posts currently on screen, so the feed copy is complete too. */
  async function expandVisibleCaptions() {
    const msgs = [...document.querySelectorAll(MSG_SEL)].filter((m) => !isCommentArticle(m) || m.closest('[role="article"]') === postContainer(m));
    for (const m of msgs) {
      const r = m.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight * 1.5) continue;
      const btn = seeMoreButtons(m)[0];
      // a "See more" that is a real link would leave the feed: the post page is read later anyway
      if (btn && !btn.closest('a[href]')) {
        press(btn);
        await sleep(500);
      }
    }
  }

  async function scanStep({ rounds = 2 } = {}) {
    let atEnd = false;
    await expandVisibleCaptions();
    harvest();
    for (let i = 0; i < rounds; i++) {
      const before = document.documentElement.scrollHeight;
      window.scrollBy({ top: window.innerHeight * 1.4, behavior: 'smooth' });
      await sleep(1400 + Math.random() * 900);
      await expandVisibleCaptions();
      harvest();
      atEnd = document.documentElement.scrollHeight <= before && window.innerHeight + window.scrollY >= before - 10;
    }
    await sleep(400);
    harvest();
    const loggedOut = !!document.querySelector('input[name="email"]') && !!document.querySelector('input[name="pass"], input[type="password"]');
    return { items: state.order.map((u) => state.items.get(u)), atEnd, loggedOut };
  }

  // ─── Single post ───────────────────────────────────────────

  async function waitFor(fn, timeout = 12000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(300);
    }
    return fn();
  }

  function mainMessage() {
    return [...document.querySelectorAll(MSG_SEL)].find((m) => !isCommentArticle(m)) ?? null;
  }

  /** Links to the post's own photos (each opens the full-size image). */
  function photoLinks(root) {
    const out = [];
    for (const a of root.querySelectorAll('a[href]')) {
      if (isCommentArticle(a) && a.closest('[role="article"]') !== root) continue;
      const url = cleanPostUrl(a.getAttribute('href'));
      if (url && /\/photo\/\?fbid=|\/photos\//.test(url) && !out.includes(url)) out.push(url);
    }
    return out;
  }

  /** On a photo page: the full-size image. */
  async function photo() {
    const img = await waitFor(() =>
      [...document.querySelectorAll('img[data-visualcompletion="media-vc-image"]')]
        .filter((i) => i.naturalWidth > 0)
        .sort((a, b) => b.naturalWidth - a.naturalWidth)[0],
    );
    return img ? { src: img.currentSrc || img.src, width: img.naturalWidth } : null;
  }

  async function extract({ pageName: knownName } = {}) {
    const isPhoto = /^\/photo/.test(location.pathname) || /\/photos\//.test(location.pathname);
    await waitFor(() => mainMessage() || document.querySelector('img[data-visualcompletion="media-vc-image"]') || document.querySelector('[role="article"]'));
    await sleep(800);

    const msg = mainMessage();
    let root = msg ? postContainer(msg) : null;
    if (!root && isPhoto) root = document.querySelector('[role="complementary"]') || document.querySelector('[role="main"]');
    if (!root) root = document.querySelector('[role="main"]') || document.body;

    let caption = '';
    if (msg) {
      await expandCaption(() => mainMessage());
      caption = readCaption(mainMessage() || msg, { mutate: true });
    }
    const captionTruncated = /(…|\.\.\.)\s*$/.test(caption) || (!!mainMessage() && seeMoreButtons(mainMessage()).length > 0);

    let images = [];
    if (isPhoto) {
      const big = [...document.querySelectorAll('img[data-visualcompletion="media-vc-image"]')].sort((a, b) => b.naturalWidth - a.naturalWidth)[0];
      if (big?.src) images = [big.src];
    }
    if (!images.length) images = postImages(root);

    // Related article: a link in the Page's own comment first, then any comment, then the caption
    const profile = root.querySelector('[data-ad-rendering-role="profile_name"]')?.innerText.split('\n')[0].trim();
    const name = (knownName || profile || pageName()).toLowerCase();
    const linksIn = (els) => els.flatMap((el) => [...el.querySelectorAll('a[href]')].map((a) => decodeLink(a.href))).filter(Boolean);
    const findArticle = () => {
      const comments = [...root.querySelectorAll('[role="article"][aria-label]')].filter((c) => c !== root);
      const byPage = comments.filter((c) => name && c.getAttribute('aria-label').toLowerCase().includes(name));
      const m = mainMessage();
      return [...new Set([...linksIn(byPage), ...linksIn(comments), ...(m ? linksIn([m]) : [])])];
    };
    // Every link found, Page's own comment first (the app keeps the first one that still opens)
    let articleUrls = findArticle();
    if (!articleUrls.length) {
      await expandComments(root);
      articleUrls = findArticle();
    }

    return { caption, captionTruncated, images, photoLinks: isPhoto ? [] : photoLinks(root).slice(0, 20), articleUrl: articleUrls[0] ?? null, articleUrls: articleUrls.slice(0, 5), url: location.href };
  }

  // ─── Photos tab ("See all photos") ─────────────────────
  // Each photo of the Page's grid opens a viewer with the full-size image, the post caption and
  // the comments side by side, so one page load gives everything.

  /** Photos uploaded with the Page's posts (set=pb.…); the profile picture and albums use set=a.… */
  function gridPhotos() {
    const out = [];
    for (const a of document.querySelectorAll('[role="main"] a[href]')) {
      const href = a.getAttribute('href');
      if (!/[?&]set=pb\./.test(href) || !a.querySelector('img')) continue;
      const url = cleanPostUrl(href);
      if (url && !out.includes(url)) out.push(url);
    }
    return out;
  }

  async function scanPhotos({ rounds = 2 } = {}) {
    let atEnd = false;
    for (let i = 0; i < rounds; i++) {
      const before = document.documentElement.scrollHeight;
      window.scrollBy({ top: window.innerHeight * 1.4, behavior: 'smooth' });
      await sleep(1300 + Math.random() * 800);
      atEnd = document.documentElement.scrollHeight <= before && window.innerHeight + window.scrollY >= before - 10;
    }
    const loggedOut = !!document.querySelector('input[name="email"]') && !!document.querySelector('input[name="pass"], input[type="password"]');
    return { items: gridPhotos().map((url) => ({ url, caption: '', images: [] })), atEnd, loggedOut };
  }

  /** The viewer's side panel (caption + comments). */
  const photoPanel = () => document.querySelector('[role="complementary"]');

  /** The caption: the longest text block of the panel that is not part of a comment. */
  function photoCaptionEl() {
    const panel = photoPanel();
    if (!panel) return null;
    const known = [...panel.querySelectorAll(MSG_SEL)].find((m) => !m.closest('[role="article"]'));
    if (known) return known;
    const blocks = [...panel.querySelectorAll('[dir="auto"]')].filter(
      (el) => !el.closest('[role="article"], h1, h2, h3, h4, a') && !el.parentElement?.closest('[dir="auto"]'),
    );
    return blocks.sort((a, b) => b.innerText.length - a.innerText.length).find((el) => el.innerText.trim().length >= 20) ?? null;
  }

  async function extractPhoto({ pageName: knownName } = {}) {
    await waitFor(() => photoPanel() && document.querySelector('img[data-visualcompletion="media-vc-image"]'));
    await sleep(900);

    await expandCaption(() => photoCaptionEl());
    const el = photoCaptionEl();
    const caption = el ? readCaption(el, { mutate: true }) : '';
    const captionTruncated = /(…|\.\.\.)\s*$/.test(caption) || (!!el && seeMoreButtons(el).length > 0);

    const big = await photo();
    const images = big?.src ? [big.src] : [];

    const panel = photoPanel() || document.body;
    const name = (knownName || pageName()).toLowerCase();
    const linksIn = (els) => els.flatMap((x) => [...x.querySelectorAll('a[href]')].map((a) => decodeLink(a.href))).filter(Boolean);
    const findArticle = () => {
      const comments = [...panel.querySelectorAll('[role="article"][aria-label]')];
      const byPage = comments.filter((c) => name && c.getAttribute('aria-label').toLowerCase().includes(name));
      const cap = photoCaptionEl();
      return [...new Set([...linksIn(byPage), ...linksIn(comments), ...(cap ? linksIn([cap]) : [])])];
    };
    // Every link found, Page's own comment first (the app keeps the first one that still opens)
    let articleUrls = findArticle();
    if (!articleUrls.length) {
      await expandComments(panel);
      articleUrls = findArticle();
    }
    return { caption, captionTruncated, images, photoLinks: [], articleUrl: articleUrls[0] ?? null, articleUrls: articleUrls.slice(0, 5), url: location.href };
  }

  // ─── Walking the photo viewer ─────────────────────────
  // Open the first photo of the grid, then step with the viewer's "next" arrow: every post photo
  // of the Page is reached one after the other, without depending on how far the grid scrolls.

  /** The first post photo of the Photos grid (waits a little for the grid to render). */
  async function firstPhoto() {
    await waitFor(() => gridPhotos().length > 0, 12000);
    const loggedOut = !!document.querySelector('input[name="email"]') && !!document.querySelector('input[name="pass"], input[type="password"]');
    return { url: gridPhotos()[0] ?? null, loggedOut };
  }

  const NEXT_LABELS = [
    'next photo', 'next', 'ảnh tiếp theo', 'tiếp theo', 'seuraava kuva', 'seuraava', 'nästa foto', 'nästa',
    'foto siguiente', 'siguiente', 'próxima foto', 'photo suivante', 'suivant', 'nächstes foto', 'weiter',
  ];

  function nextButton() {
    const buttons = [...document.querySelectorAll('[aria-label][role="button"], button[aria-label], a[aria-label]')];
    for (const label of NEXT_LABELS) {
      const hit = buttons.find((b) => b.getAttribute('aria-label').trim().toLowerCase() === label && b.offsetParent !== null);
      if (hit) return hit;
    }
    return null;
  }

  const mediaSrc = () => document.querySelector('img[data-visualcompletion="media-vc-image"]')?.src ?? '';

  /** Moves the viewer to the next photo. Resolves with whether it moved, and the new address. */
  async function nextPhoto() {
    await waitFor(() => mediaSrc(), 8000);
    const beforeUrl = location.href;
    const beforeSrc = mediaSrc();
    const btn = nextButton();
    if (btn) btn.click();
    else {
      for (const type of ['keydown', 'keyup']) {
        document.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39, bubbles: true }));
      }
    }
    const moved = await waitFor(() => location.href !== beforeUrl, 8000);
    if (moved) await waitFor(() => mediaSrc() && mediaSrc() !== beforeSrc, 8000);
    return { moved: !!moved, url: location.href, clicked: !!btn };
  }

  /** After opening a photo address directly: is the viewer (big image + next arrow) there? */
  async function isViewer() {
    const ok = await waitFor(() => mediaSrc() && (nextButton() || photoPanel()), 12000);
    return { ok: !!ok, url: location.href };
  }

  window.__fcaCollector = { scanStep, scanPhotos, extract, extractPhoto, photo, firstPhoto, nextPhoto, isViewer, pageName: () => pageName() };
})();
