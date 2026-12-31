// Injected into gemini.google.com by the background worker. It only fills the composer (image +
// prompt) and shows a small panel: YOU press Gemini's send button. When the picture is made, the
// panel's "Save to app" button (your click) sends that picture back to your local app.
(() => {
  // Already here from this version: keep it. From an older version (extension reloaded): replace it.
  const VERSION = chrome.runtime.getManifest().version;
  if (window.__fcaGemini?.v === VERSION) return;
  document.getElementById('fca-gemini-panel')?.remove();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  /** Gemini's prompt box (a contenteditable editor). */
  function editor() {
    const list = [
      ...document.querySelectorAll('rich-textarea [contenteditable="true"], .ql-editor[contenteditable="true"], div[contenteditable="true"][role="textbox"]'),
    ].filter(visible);
    return list[list.length - 1] || null;
  }

  /** The block around the prompt box (where attached files show). */
  function inputArea(ed) {
    return ed.closest('input-area-v2, [class*="input-area"], fieldset, form') || ed.parentElement?.parentElement?.parentElement || document.body;
  }

  const previewCount = (area) =>
    [...area.querySelectorAll('img, [class*="file-preview"], [class*="attachment"], uploader-file-preview')].filter(visible).length;

  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(250);
    }
    return null;
  }

  function dataUrlToFile(dataUrl, name) {
    const [head, b64] = dataUrl.split(',');
    const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/png';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name || 'image.png', { type: mime });
  }

  /** Puts the image in the composer: paste, then drop, then a file input if there is one. */
  async function attach(ed, file) {
    const area = inputArea(ed);
    const before = previewCount(area);
    const added = () => previewCount(area) > before;

    ed.focus();
    const dt = new DataTransfer();
    dt.items.add(file);
    ed.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    if (await waitFor(added, 4000)) return 'ok';

    for (const target of [ed, area]) {
      const d = new DataTransfer();
      d.items.add(file);
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true }));
      }
      if (await waitFor(added, 3000)) return 'ok';
    }

    const input = [...document.querySelectorAll('input[type="file"]')].find((i) => !i.accept || /image/.test(i.accept));
    if (input) {
      const d = new DataTransfer();
      d.items.add(file);
      input.files = d.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (await waitFor(added, 4000)) return 'ok';
    }
    return 'not attached';
  }

  function typePrompt(ed, text) {
    ed.focus();
    const sel = window.getSelection();
    sel.selectAllChildren(ed);
    sel.collapseToEnd();
    if (!document.execCommand('insertText', false, text)) {
      ed.textContent = text;
      ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    }
    return (ed.innerText || '').includes(text.slice(0, 30)) ? 'ok' : 'not typed';
  }

  // 'gemini' (gemini.google.com) or 'flow' (Google Flow, image mode: flow.js fills it)
  let site = /flow\.google\.com|labs\.google/.test(location.host) ? 'flow' : 'gemini';
  const siteName = () => (site === 'flow' ? 'Flow' : 'Gemini');
  let baseline = new Set(); // Flow: pictures already on the page when the image was filled

  const srcOf = (img) => img.currentSrc || img.src;
  const bigImg = (img) => img.complete && img.naturalWidth >= 256 && img.getBoundingClientRect().width >= 80;

  /** Flow: the new picture on the page since the image was filled (not the uploaded one). */
  function flowResults() {
    return [...document.images].filter((img) => bigImg(img) && !baseline.has(srcOf(img)) && !img.dataset.fcaUpload && !img.closest('#fca-gemini-panel') && !/^data:image\/svg/.test(srcOf(img)));
  }
  function flowResult() {
    return flowResults()[0] || null;
  }

  /** How different two pictures look (0 = the same picture), on a small grey thumbnail. */
  async function pictureDiff(a, b) {
    const load = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
    const grey = (img) => {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, 32, 32);
      const d = g.getImageData(0, 0, 32, 32).data;
      const out = [];
      for (let i = 0; i < d.length; i += 4) out.push(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]);
      return out;
    };
    const [x, y] = [grey(await load(a)), grey(await load(b))];
    return x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length;
  }

  /** The newest picture Gemini made (not the one you sent). */
  function resultImage() {
    if (site === 'flow') return flowResult();
    const big = (img) => img.complete && img.naturalWidth >= 256 && img.getBoundingClientRect().width >= 120;
    const inResponse = [...document.querySelectorAll('model-response img, generated-image img, single-image img, [class*="model-response"] img, [class*="response-container"] img')]
      .filter((img) => big(img) && !img.closest('user-query, [class*="user-query"]'));
    if (inResponse.length) return inResponse[inResponse.length - 1];
    const ed = editor();
    const area = ed ? inputArea(ed) : null;
    const rest = [...document.images].filter(
      (img) => big(img) && !img.closest('user-query, [class*="user-query"]') && !(area && area.contains(img)) && !img.closest('#fca-gemini-panel'),
    );
    return rest[rest.length - 1] || null;
  }

  async function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  /** The result as a data: URL: read here, or by the extension when the page may not read it. */
  async function readResult(img) {
    const src = img.currentSrc || img.src;
    if (/^(blob|data):/.test(src)) return blobToDataUrl(await (await fetch(src)).blob());
    const viaBg = await chrome.runtime.sendMessage({ type: 'gemini-fetch', url: src }).catch(() => null);
    if (viaBg?.dataUrl) return viaBg.dataUrl;
    try {
      return await blobToDataUrl(await (await fetch(src, { credentials: 'include' })).blob());
    } catch {
      throw new Error(viaBg?.error || 'Could not read the picture');
    }
  }

  // ─── Panel ────────────────────────────────────────────────────────────────────────────────────
  let current = null; // { itemId, left, country, dataUrl, name }

  function panel() {
    let el = document.getElementById('fca-gemini-panel');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'fca-gemini-panel';
    el.style.cssText =
      'position:fixed;right:16px;top:76px;z-index:2147483647;width:300px;background:#fff;color:#0f172a;border:2px solid #4f46e5;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.25);font:13px/1.4 system-ui,sans-serif;padding:12px';
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <b data-title>FCA · image queue</b>
        <button data-x style="color:#64748b;border:0;background:none;cursor:pointer;font-size:16px;color:#64748b">×</button>
      </div>
      <div data-text style="margin-bottom:8px"></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button data-next style="flex:1;background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:8px;cursor:pointer;font-weight:600">Save &amp; next ➜</button>
        <button data-copy style="color:#0f172a;background:#e2e8f0;border:0;border-radius:8px;padding:8px;cursor:pointer">Copy image</button>
        <button data-skip style="color:#0f172a;background:#e2e8f0;border:0;border-radius:8px;padding:8px;cursor:pointer">Skip</button>
      </div>`;
    document.body.appendChild(el);
    el.querySelector('[data-x]').onclick = () => el.remove();
    el.querySelector('[data-next]').onclick = next;
    el.querySelector('[data-copy]').onclick = copyOriginal;
    el.querySelector('[data-skip]').onclick = () => {
      if (!current) return;
      say('Skipping…');
      chrome.runtime.sendMessage({ type: 'gemini-skip', itemId: current.itemId, tool: site }).catch(() => {});
    };
    return el;
  }

  function say(html, { buttons = true, error = false } = {}) {
    const el = panel();
    const t = el.querySelector('[data-text]');
    t.innerHTML = html;
    el.querySelector('[data-title]').textContent = `FCA · ${siteName()} queue`;
    t.style.color = error ? '#b91c1c' : '#0f172a';
    for (const b of el.querySelectorAll('[data-next],[data-copy],[data-skip]')) b.style.display = buttons ? '' : 'none';
  }

  /** Saves Gemini's picture for this image in the app and loads the next image. */
  async function next() {
    if (!current) return;
    const img = resultImage();
    if (!img) return say(`No new picture found yet. Wait until ${siteName()} has made it, then press Save &amp; next again.`, { error: true });
    say('Saving this picture, loading the next image…');
    try {
      let dataUrl = null;
      if (site === 'flow') {
        // Never save the uploaded original: it also shows up as a new picture in the project
        for (const cand of flowResults()) {
          const data = await readResult(cand);
          const diff = await pictureDiff(data, current.dataUrl).catch(() => 99);
          if (diff < 6) {
            cand.dataset.fcaUpload = current.name || 'original';
            continue;
          }
          dataUrl = data;
          break;
        }
        if (!dataUrl) return say('The only new picture is the original you sent. Wait until Flow has made the new one, then press Save &amp; next again.', { error: true });
      } else dataUrl = await readResult(img);
      const res = await chrome.runtime.sendMessage({ type: 'gemini-next', itemId: current.itemId, dataUrl, tool: site });
      if (res?.error) throw new Error(res.error);
    } catch (err) {
      say(`Not saved: ${err?.message || err}`, { error: true });
    }
  }


  async function copyOriginal() {
    if (!current) return;
    try {
      const file = dataUrlToFile(current.dataUrl, current.name);
      let blob = file;
      if (file.type !== 'image/png') {
        const bmp = await createImageBitmap(file);
        const c = document.createElement('canvas');
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      say(`Image copied: click in ${siteName()}'s prompt box and press Ctrl+V, then send ➤.`);
    } catch (err) {
      say(`Could not copy: ${err?.message || err}`, { error: true });
    }
  }

  window.__fcaGemini = {
    v: VERSION,
    /** Fills a fresh chat with the image and the prompt. Never presses send. */
    async fill({ itemId, dataUrl, name, prompt, left, country }) {
      current = { itemId, dataUrl, name, left, country };
      say('Filling Gemini…', { buttons: false });
      const ed = await waitFor(editor, 20000);
      if (!ed) {
        say('Gemini\'s prompt box was not found. Is this browser logged in to Gemini?', { error: true });
        return { ok: false, error: 'no prompt box' };
      }
      await sleep(600);
      const image = await attach(ed, dataUrlToFile(dataUrl, name));
      const text = typePrompt(ed, prompt);
      const info = `${left > 1 ? `${left} left · ` : ''}${country}`;
      if (image === 'ok' && text === 'ok') {
        say(`<b>Ready (${info}).</b><br>1. Press Gemini's send button ➤<br>2. When the picture is made, press <b>Save &amp; next ➜</b>.`);
      } else {
        say(
          `<b>${info}</b><br>${image === 'ok' ? '' : 'The image was not attached: press <b>Copy image</b>, then Ctrl+V in Gemini\'s box.<br>'}${text === 'ok' ? '' : 'The prompt was not typed: copy it from the app.<br>'}Then press send ➤, and <b>Save &amp; next ➜</b> when the picture is made.`,
          { error: image !== 'ok' },
        );
      }
      return { ok: true, image, text };
    },
    /** Flow: flow.js has put the image + prompt in; show the panel and remember what is on the page. */
    flowReady({ itemId, dataUrl, name, left, country, problems }) {
      site = 'flow';
      current = { itemId, dataUrl, name, left, country };
      baseline = new Set([...document.images].map(srcOf));
      const info = `${left > 1 ? `${left} left · ` : ''}${country}`;
      if (problems?.length) {
        say(`<b>${info}</b><br>${problems.join('<br>')}<br>Fix it by hand (Copy image, or copy the prompt from the app), press the arrow ➜, then <b>Save &amp; next ➜</b>.`, { error: true });
      } else {
        say(`<b>Ready (${info}).</b><br>1. Press Flow's arrow ➜ (Bắt đầu tạo)<br>2. When the picture is made, press <b>Save &amp; next ➜</b>.`);
      }
      return { ok: true };
    },
    status({ text, error, done }) {
      say(text, { buttons: !done, error });
      return { ok: true };
    },
  };
})();
