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
      </div>
      <div data-batch style="display:none;gap:6px;flex-wrap:wrap">
        <button data-saveall style="flex:1;background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:8px;cursor:pointer;font-weight:600">Save all</button>
        <button data-prompt style="color:#0f172a;background:#e2e8f0;border:0;border-radius:8px;padding:8px;cursor:pointer">Copy prompt</button>
      </div>
      <div data-review style="display:none;max-height:55vh;overflow:auto;margin-top:8px"></div>`;
    document.body.appendChild(el);
    el.querySelector('[data-x]').onclick = () => el.remove();
    el.querySelector('[data-next]').onclick = next;
    el.querySelector('[data-copy]').onclick = copyOriginal;
    el.querySelector('[data-saveall]').onclick = () => void matchAll();
    el.querySelector('[data-prompt]').onclick = () => void copyPrompt();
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
    for (const b of el.querySelectorAll('[data-next],[data-copy],[data-skip]')) b.style.display = buttons && !batch ? '' : 'none';
    el.querySelector('[data-batch]').style.display = batch && buttons ? 'flex' : 'none';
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

  // ─── Batch: every queued image uploaded at once; "Save all" matches each new picture ──────────
  let batch = null; // { items: [{ itemId, dataUrl, name, country, prompt }], saved: Set<itemId> }
  let proposal = []; // [{ itemId, dataUrl }] shown for review

  /** Small RGB thumbnail (16×16) to tell which original a new picture was made from. */
  async function colors(src) {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 16, 16);
    return g.getImageData(0, 0, 16, 16).data;
  }
  const colorDiff = (a, b) => {
    let s = 0;
    for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    return s / (a.length / 4) / 3;
  };

  async function copyPrompt() {
    if (!batch) return;
    const prompts = [...new Set(batch.items.filter((i) => !batch.saved.has(i.itemId)).map((i) => i.prompt))];
    await navigator.clipboard.writeText(prompts[0] || '').catch(() => {});
    say(prompts.length > 1
      ? `Prompt copied (${batch.items.find((i) => i.prompt === prompts[0])?.country}). Some images are for another country: their prompt differs, see the app.`
      : 'Prompt copied: paste it (Ctrl+V) in Flow\'s prompt box with each image.');
  }

  const left = () => batch.items.filter((i) => !batch.saved.has(i.itemId));

  /** Finds the new pictures, pairs each with the original it looks most like, and shows the pairs. */
  async function matchAll() {
    if (!batch) return;
    const todo = left();
    if (!todo.length) return say('<b>All images of this batch are saved.</b>', { buttons: false });
    say('Looking at the new pictures…');
    const originals = [];
    for (const it of todo) originals.push({ it, c: await colors(it.dataUrl) });
    const seen = new Set();
    const pics = [];
    for (const img of flowResults()) {
      const src = srcOf(img);
      if (seen.has(src) || batch.usedSrc.has(src)) continue;
      seen.add(src);
      let data;
      try { data = await readResult(img); } catch { continue; }
      const c = await colors(data);
      // The uploaded originals also show as pictures: never save one of them. Flow's own copy of each
      // upload was remembered when the uploads finished; a near copy of an original is skipped too.
      const upload = batch.uploadSigs.some((u) => colorDiff(c, u) < 5);
      let orig = upload;
      for (const it of batch.items) {
        if (orig) break;
        const oc = batch.origColors.get(it.itemId);
        if (oc && colorDiff(c, oc) < 7 && (await pictureDiff(data, it.dataUrl).catch(() => 99)) < 7) orig = true;
      }
      if (orig) { img.dataset.fcaUpload = 'original'; continue; }
      if (pics.some((p) => colorDiff(p.c, c) < 2)) continue; // the same picture shown twice
      pics.push({ src, data, c });
    }
    if (!pics.length) return say('No new picture found yet. Make the pictures in Flow first (each image in the prompt ➜), then press <b>Save all</b>.', { error: true });
    // Best pairs first: each picture and each original used once
    const pairs = [];
    for (const p of pics) for (const o of originals) pairs.push({ p, o, d: colorDiff(p.c, o.c) });
    pairs.sort((a, b) => a.d - b.d);
    const usedP = new Set(), usedO = new Set();
    proposal = [];
    for (const x of pairs) {
      if (usedP.has(x.p) || usedO.has(x.o)) continue;
      usedP.add(x.p); usedO.add(x.o);
      proposal.push({ itemId: x.o.it.itemId, dataUrl: x.p.data, src: x.p.src, original: x.o.it.dataUrl, d: x.d, ok: x.d < 60 });
    }
    review(pics.length, todo.length);
  }

  function review(found, waiting) {
    const el = panel();
    const box = el.querySelector('[data-review]');
    box.style.display = 'block';
    box.innerHTML = proposal
      .map((p, i) => `<label style="display:flex;align-items:center;gap:6px;margin:4px 0;padding:4px;border-radius:8px;background:${p.ok ? '#f8fafc' : '#fef2f2'}">
        <input type="checkbox" data-i="${i}" ${p.ok ? 'checked' : ''}>
        <img src="${p.original}" style="width:56px;height:56px;object-fit:cover;border-radius:6px">
        <span style="color:#64748b">➜</span>
        <img src="${p.dataUrl}" style="width:56px;height:56px;object-fit:cover;border-radius:6px">
        <span style="font-size:11px;color:${p.ok ? '#64748b' : '#b91c1c'}">${p.ok ? 'match' : 'unsure'}</span>
      </label>`)
      .join('') + '<button data-confirm style="width:100%;margin-top:6px;background:#16a34a;color:#fff;border:0;border-radius:8px;padding:8px;cursor:pointer;font-weight:600">Save the ticked pictures</button>';
    box.querySelector('[data-confirm]').onclick = () => void saveTicked();
    say(`<b>${found} new picture(s), ${waiting} image(s) waiting.</b><br>Check each pair (original ➜ new picture): untick a wrong one, then press <b>Save the ticked pictures</b>.`);
  }

  async function saveTicked() {
    const el = panel();
    const box = el.querySelector('[data-review]');
    const ticked = [...box.querySelectorAll('input[data-i]:checked')].map((c) => proposal[Number(c.dataset.i)]);
    if (!ticked.length) return say('Nothing ticked.', { error: true });
    say(`Saving ${ticked.length} picture(s) in the app…`);
    const res = await chrome.runtime.sendMessage({ type: 'gemini-batch-save', results: ticked.map((p) => ({ itemId: p.itemId, dataUrl: p.dataUrl })), tool: 'flow' }).catch((e) => ({ error: String(e?.message || e) }));
    if (res?.error) return say(`Not saved: ${res.error}`, { error: true });
    for (const p of ticked) { batch.saved.add(p.itemId); batch.usedSrc.add(p.src); }
    box.style.display = 'none';
    box.innerHTML = '';
    const rest = left().length;
    say(rest ? `<b>${ticked.length} sent to the app.</b> ${rest} image(s) still waiting: make them, then press <b>Save all</b> again.` : `<b>${ticked.length} sent to the app: batch finished.</b>`, { buttons: rest > 0 });
  }

  window.__fcaGemini = {
    v: VERSION,
    /** Fills a fresh chat with the image and the prompt. Never presses send. */
    async fill({ itemId, dataUrl, name, prompt, left, country }) {
      batch = null;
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
      batch = null;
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
    /** Batch: remember the queued images and what is already on the page, before the uploads. */
    async batchStart({ items }) {
      site = 'flow';
      current = null;
      batch = { items, saved: new Set(), usedSrc: new Set(), origColors: new Map(), uploadSigs: [] };
      for (const it of items) batch.origColors.set(it.itemId, await colors(it.dataUrl).catch(() => null));
      baseline = new Set([...document.images].map(srcOf));
      say(`Uploading ${items.length} image(s)…`, { buttons: false });
      return { ok: true };
    },
    async batchReady({ failed, aspectError }) {
      // Everything new on the page right now is an upload: remember how Flow shows each one
      if (batch) {
        for (const img of flowResults()) {
          img.dataset.fcaUpload = img.dataset.fcaUpload || 'original';
          batch.usedSrc.add(srcOf(img));
          try { batch.uploadSigs.push(await colors(await readResult(img))); } catch { /* not readable: the other checks still apply */ }
        }
        baseline = new Set([...document.images].map(srcOf));
      }
      const n = batch?.items.length ?? 0;
      const bad = failed?.length ? `<br><span style="color:#b91c1c">Not uploaded: image ${failed.map((f) => f.index).join(', ')} (${failed[0].error}). Add them by hand (Copy image from the app).</span>` : '';
      say(`<b>${n - (failed?.length || 0)} of ${n} image(s) are in the project.</b>${aspectError ? `<br>${aspectError}` : ''}<br>For each: add it to the prompt (right-click ➜ Thêm vào câu lệnh), paste the prompt (<b>Copy prompt</b>), press ➜. When all pictures are made, press <b>Save all</b>.${bad}`);
      return { ok: true };
    },
    status({ text, error, done }) {
      say(text, { buttons: !done, error });
      return { ok: true };
    },
  };
})();
