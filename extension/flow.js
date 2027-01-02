// Runs inside a Google Flow tab of the user's own logged-in Chrome. It does what the user does by
// hand: new project, upload the image, paste the prompt, add the image to the prompt, check the
// video settings, click Create, wait for the video and read it. It never logs in, never changes
// accounts and never changes the video settings (the user picks them once in Flow).
// The background worker calls these functions one by one (window.__fcaFlow).
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  if (window.__fcaFlow?.v === VERSION) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

  async function waitFor(fn, timeout = 15000, step = 300) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try {
        const v = fn();
        if (v) return v;
      } catch {
        /* page still rendering */
      }
      await sleep(step);
    }
    return null;
  }

  const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const label = (el) => norm(`${el.getAttribute?.('aria-label') || ''} ${el.getAttribute?.('title') || ''} ${el.innerText || el.textContent || ''}`);

  /** Clickable elements (buttons, menu items, links) whose text / aria-label matches. */
  function clickables(re, root = document) {
    return [...root.querySelectorAll('button, [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="radio"], a')]
      .filter((el) => visible(el) && re.test(label(el)));
  }

  function press(el) {
    el.scrollIntoView?.({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window, button: 0, buttons: type.endsWith('down') ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, ...at }));
    }
    el.click();
  }

  function hover(el) {
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']) {
      el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
    }
  }

  const pageText = () => norm(document.body?.innerText || '');

  // ─── Where are we ─────────────────────────────────────────────

  /** The prompt box: a textarea or a rich-text editor. */
  function promptBox() {
    const boxes = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')].filter(visible);
    // The prompt box sits at the bottom of the page: take the lowest, widest one
    boxes.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    return boxes[0] || null;
  }

  /** The bar around the prompt box (holds +, the settings pill and the Create arrow). */
  function composer() {
    const box = promptBox();
    if (!box) return null;
    // The prompt bar never holds the big pictures of the grid: never go up to a block that does
    // (else the whole grid counts as "prompt bar" and the new video is never seen)
    const holdsGrid = (el) => [...el.querySelectorAll('img, video')].some((m) => m.getBoundingClientRect().width >= 120);
    let el = box.parentElement;
    let lastOk = box.parentElement;
    for (let i = 0; el && i < 10; i++, el = el.parentElement) {
      if (holdsGrid(el)) break;
      lastOk = el;
      if (el.querySelectorAll('button').length >= 3 && /Video|Hình ảnh|Image|Nano Banana|Imagen|\bx[1-4]\b/i.test(el.innerText || '')) return el;
    }
    return lastOk;
  }

  function state() {
    const loggedOut =
      /accounts\.google\.com/.test(location.host) ||
      (!promptBox() && clickables(/^(Đăng nhập|Sign in|Log in)\b/i).length > 0);
    return { url: location.href, inProject: /\/project\//.test(location.pathname), loggedOut, hasPrompt: !!promptBox() };
  }

  /** "New project" on the home page: a card or a button; take the smallest element with that text. */
  function newProjectButton() {
    const hit = clickables(/Dự án mới|New project/i)[0];
    if (hit) return hit;
    const els = [...document.querySelectorAll('div, span, p, h2, h3')].filter((el) => {
      const t = norm(el.innerText);
      return visible(el) && t.length < 40 && /(Dự án mới|New project)$/i.test(t);
    });
    els.sort((a, b) => a.innerText.length - b.innerText.length || b.querySelectorAll('*').length - a.querySelectorAll('*').length);
    const el = els[0];
    return el ? el.closest('button, a, [role="button"], [tabindex]') || el : null;
  }

  /** A small label at the bottom of the Flow page saying what the extension is doing. */
  function say({ text, alert }) {
    let el = document.getElementById('fca-flow-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fca-flow-status';
      el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;max-width:420px;padding:8px 12px;border-radius:10px;background:#1d4ed8;color:#fff;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);pointer-events:none';
      document.documentElement.appendChild(el);
    }
    el.textContent = `FCA: ${text}`;
    el.style.background = alert ? '#dc2626' : '#1d4ed8';
    el.style.fontSize = alert ? '16px' : '13px';
    el.style.maxWidth = alert ? '560px' : '420px';
    return { ok: true };
  }

  async function newProject() {
    const btn = await waitFor(newProjectButton, 20000);
    if (!btn) return { ok: false, error: 'Could not find "New project" on the Flow home page' };
    press(btn);
    const ok = await waitFor(() => /\/project\//.test(location.pathname) && promptBox(), 30000);
    return ok ? { ok: true, url: location.href } : { ok: false, error: 'Flow did not open the new project' };
  }

  // ─── Settings pill ("Video · 360p · 4 giây · 9:16 · x1") ─────

  /** Video mode: "Video · 360p · 4 giây · 9:16 · x1"; Image mode: "🍌 Nano Banana 2 Lite · 9:16 · x1". */
  function settingsPill() {
    const root = composer() || document;
    const els = [...root.querySelectorAll('button, [role="button"]')].filter((el) => {
      const t = el.innerText || '';
      return visible(el) && (/(Video|Hình ảnh|Image)\s*·/i.test(t) || /Nano Banana|Imagen|\bx[1-4]\b/i.test(t));
    });
    return els[0] || null;
  }

  const pillText = () => norm(settingsPill()?.innerText || '').replace(/crop_\S+|aspect_ratio|\bcrop\b/gi, '').trim();

  /** The Image / Video choice in the settings panel (its icon name stripped). */
  function modeChoice(mode) {
    const want = mode === 'video' ? /^Video$/i : /^(Hình ảnh|Image)$/i;
    const pill = settingsPill();
    return [...document.querySelectorAll('button, [role="button"], [role="tab"], [role="radio"]')].find((el) => {
      if (!visible(el) || (pill && (pill === el || pill.contains(el)))) return false;
      const t = norm(el.innerText).replace(/\b(image|photo|videocam|movie|smart_display)\b/gi, '').trim();
      return want.test(t);
    });
  }

  /**
   * Puts the prompt bar in Image or Video mode, making one result per prompt (x1), as the user would
   * in the settings panel. Model, size and the rest are left as the user chose them.
   */
  /**
   * Puts the prompt bar in Video mode (or Image), making one result per prompt (x1), as the user would
   * in the settings panel. Model, size and the rest are left as the user chose them.
   */
  async function setMode({ mode, aspect }) {
    const pill = await waitFor(settingsPill, 10000);
    if (!pill) return { ok: false, error: 'Could not find the settings next to the prompt box in Flow' };
    const isMode = () => (mode === 'video' ? /^Video\b/i.test(pillText()) : !/^Video\b/i.test(pillText()));
    const single = () => !/\bx[2-4]\b/i.test(pillText());
    // Frame: 9:16 for videos, 1:1 for pictures (shown in the pill, e.g. "Video · 360p · 4 giây · 9:16 · x1")
    const ratioRe = aspect ? new RegExp(`(^|[^\\d])${aspect.replace(':', '\\s*:\\s*')}([^\\d]|$)`) : null;
    const aspectOk = () => !ratioRe || ratioRe.test(pillText());
    if (isMode() && single() && aspectOk()) return { ok: true, text: pillText() };
    press(pill);
    await sleep(800);
    const choice = await waitFor(() => modeChoice(mode), 5000);
    if (choice && !isMode()) {
      press(choice);
      await sleep(800);
    }
    const one = clickables(/^x1$/i)[0];
    if (one && !single()) {
      press(one);
      await sleep(400);
    }
    if (ratioRe && !aspectOk()) await chooseAspect(ratioRe, pill);
    await closeMenus();
    await sleep(500);
    if (isMode() && single()) {
      if (!aspectOk()) return { ok: true, text: pillText(), aspectError: `Could not set the frame to ${aspect} (Flow shows "${pillText()}"): choose ${aspect} by hand in Flow.` };
      return { ok: true, text: pillText() };
    }
    const want = mode === 'video' ? 'Video x1' : 'Image x1';
    return { ok: false, text: pillText(), error: `Could not set Flow to ${want} (it shows "${pillText()}"). Choose it by hand in Flow, then start again.` };
  }

  /** In the open settings panel: the frame choice (9:16, 1:1…), opening its list first if needed. */
  async function chooseAspect(ratioRe, pill) {
    const notPill = (el) => !(pill && (pill === el || pill.contains(el)));
    const option = () => clickables(/\d\s*:\s*\d/).filter(notPill).find((el) => ratioRe.test(norm(el.innerText || label(el)).replace(/crop_\S+|aspect_ratio/gi, '')));
    let opt = option();
    if (!opt) {
      // A list showing the current frame: open it
      const opener = clickables(/aspect_ratio|crop_|Tỷ lệ|khung hình|Aspect|\d\s*:\s*\d/i).filter(notPill)[0];
      if (opener) {
        press(opener);
        opt = await waitFor(option, 3000);
      }
    }
    if (opt) {
      press(opt);
      await sleep(600);
    }
  }

  function checkSettings() {
    const pill = settingsPill();
    if (!pill) return { ok: false, error: 'Could not read the video settings next to the prompt box in Flow' };
    const text = norm(pill.innerText).replace(/crop_\S+|aspect_ratio|\bcrop\b/gi, '').trim();
    if (!/^Video\b/i.test(text)) return { ok: false, text, error: `Flow is set to "${text}", not Video. Choose Video in Flow (and your usual settings), then start again.` };
    if (/\bx[2-4]\b/i.test(text)) return { ok: false, text, error: `Flow makes several videos per prompt ("${text}"). Set it to x1 in Flow, then start again.` };
    return { ok: true, text };
  }

  // ─── Upload the image ─────────────────────────────────────────

  function b64ToFile({ b64, name, mime }) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: mime || 'image/jpeg', lastModified: Date.now() });
  }

  /** The page's file <input>s: the one handed over by the picker first, then image-capable ones. */
  function fileInputs() {
    const inputs = [...document.querySelectorAll('input[type="file"]')];
    const ok = (i) => !i.accept || /image|\*|png|jpe?g|webp/i.test(i.accept);
    return [...inputs.filter((i) => i.dataset.fcaPicker === '1'), ...inputs.filter((i) => i.dataset.fcaPicker !== '1' && ok(i))];
  }

  function setFiles(input, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const baseName = (name) => name.replace(/\.[^.]+$/, '');

  /** Pictures in the project grid (not the small ones in the prompt bar). */
  function gridImages() {
    const c = composer();
    return [...document.querySelectorAll('img')].filter((img) => visible(img) && !(c && c.contains(img)) && img.getBoundingClientRect().width >= 80);
  }

  /** The "+" at the left of the prompt bar. */
  function plusButton() {
    const c = composer();
    if (!c) return null;
    const named = clickables(/\badd(_2|_circle)?\b|^\+$|Thêm nội dung|Thêm thành phần|Add media|Add ingredient/i, c)[0];
    if (named) return named;
    const buttons = [...c.querySelectorAll('button, [role="button"]')].filter(visible);
    buttons.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return buttons[0] || null;
  }

  /** The tile of the uploaded image in the project grid. */
  function tileOf(name) {
    let anchor = document.querySelector(`[data-fca-upload="${CSS.escape(name)}"]`);
    if (!anchor) {
      const base = baseName(name);
      anchor = [...document.querySelectorAll('div, span, p')].find((el) => el.childElementCount === 0 && (el.textContent || '').includes(base) && !el.closest('[contenteditable="true"], textarea'));
    }
    if (!anchor) return null;
    let el = anchor.parentElement;
    for (let i = 0; el && i < 8; i++, el = el.parentElement) {
      if (el.querySelector('img') && el.getBoundingClientRect().width < 900) {
        if (el.querySelectorAll('button, [role="button"]').length >= 1 || i >= 3) return el;
      }
    }
    return anchor.parentElement;
  }

  async function dropOnPage(file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    const at = () => document.elementFromPoint(innerWidth / 2, innerHeight / 2) || document.body;
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, clientX: innerWidth / 2, clientY: innerHeight / 2 }));
    fire(at(), 'dragenter');
    await sleep(400);
    // A drop overlay may have appeared: drop on whatever is there now
    const target = at();
    fire(target, 'dragenter');
    fire(target, 'dragover');
    await sleep(200);
    fire(target, 'drop');
  }

  /**
   * Uploads the image into the project, as "+ → Upload" does. The background has already made the
   * page's file picker hand its <input> to us instead of opening the Windows dialog.
   * Tries: the file input already on the page, "+" → Upload, then dropping the file on the page.
   */
  async function uploadImage({ b64, name, mime }) {
    const file = b64ToFile({ b64, name, mime });
    const tried = [];
    const before = new Set(gridImages().map((i) => i.currentSrc || i.src));
    const beforeEls = new Set(gridImages());
    const policyBefore = policyHits();
    let refusal = null;
    const appeared = () => {
      if (policyHits() > policyBefore) {
        refusal = policySentence();
        return true;
      }
      // A new picture: a new element with a new address (Flow may re-sign the addresses of the old ones)
      const fresh = gridImages().find((i) => !beforeEls.has(i) && !before.has(i.currentSrc || i.src));
      if (fresh) {
        fresh.dataset.fcaUpload = name;
        return fresh;
      }
      return tileOf(name);
    };
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    document.documentElement.dataset.fcaCatchPicker = '1';
    try {
      // 1. A file input already on the page: no click, so no Windows dialog
      const ready = fileInputs();
      tried.push(`inputs on page:${ready.length}`);
      for (const input of ready.slice(0, 3)) {
        setFiles(input, file);
        if (await waitFor(appeared, 15000, 700)) return refusal ? { ok: false, refused: true, error: refusal } : await settled(name);
      }
      // 2. "+" → "Upload": the page asks for a file; the picker hands us its <input>
      const plus = plusButton();
      tried.push(`plus:${plus ? JSON.stringify(label(plus).slice(0, 40)) : 'not found'}`);
      if (plus) {
        press(plus);
        await sleep(1200);
        const upload = await waitFor(() => clickables(/Tải nội dung|Tải lên|Upload/i)[0], 6000);
        tried.push(`upload button:${upload ? 'found' : 'not found'}`);
        if (upload) {
          press(upload);
          await sleep(800);
        }
      }
      const inputs = fileInputs().filter((i) => !ready.includes(i) || i.dataset.fcaPicker === '1');
      tried.push(`file inputs:${document.querySelectorAll('input[type="file"]').length} (usable ${inputs.length}${inputs[0] ? `, accept=${JSON.stringify(inputs[0].accept)}` : ''})`);
      for (const input of inputs.slice(0, 3)) {
        setFiles(input, file);
        if (await waitFor(appeared, 20000, 700)) {
          escape();
          return refusal ? { ok: false, refused: true, error: refusal } : await settled(name);
        }
      }
      // 3. Drop the file on the page ("drop media here")
      escape();
      await sleep(500);
      tried.push('drop');
      await dropOnPage(file);
      if (await waitFor(appeared, 25000, 700)) return refusal ? { ok: false, refused: true, error: refusal } : await settled(name);
      return { ok: false, error: `The image did not appear in the Flow project (${tried.join('; ')})` };
    } finally {
      delete document.documentElement.dataset.fcaCatchPicker;
    }
  }

  /** Waits until the uploaded picture has finished loading in its tile. */
  async function settled(name) {
    await sleep(1500);
    const tile = tileOf(name);
    if (tile) await waitFor(() => tile.querySelector('img')?.complete, 20000);
    return { ok: true };
  }


  // ─── Prompt ───────────────────────────────────────────────────

  const promptText = () => {
    const box = promptBox();
    return box ? (box.value ?? box.innerText ?? '') : '';
  };

  async function setPrompt({ text }) {
    const box = await waitFor(promptBox, 10000);
    if (!box) return { ok: false, error: 'Could not find the prompt box in Flow' };
    box.focus();
    if (box.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      document.execCommand('selectAll', false);
      document.execCommand('delete', false);
      document.execCommand('insertText', false, text);
      if (norm(promptText()).length < Math.min(200, text.length / 2)) {
        // Some editors ignore execCommand: paste instead
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }
    }
    await sleep(500);
    const got = norm(promptText());
    if (got.length < Math.min(200, text.length / 2)) return { ok: false, error: 'Could not type the prompt into Flow' };
    return { ok: true, length: got.length };
  }

  /** Is an image attached to the prompt (a small thumbnail in the prompt bar)? */
  function promptHasImage() {
    const c = composer();
    if (!c) return false;
    return [...c.querySelectorAll('img')].some((img) => visible(img) && img.getBoundingClientRect().width < 200);
  }

  /** Attaches the image straight to the prompt: paste it into the prompt box, else drop it on the prompt bar. */
  async function pasteImage({ b64, name, mime }) {
    const box = await waitFor(promptBox, 10000);
    if (!box) return { ok: false, error: "Could not find the prompt box in Flow" };
    if (promptHasImage()) return { ok: false, error: "The prompt already holds a picture" };
    const file = b64ToFile({ b64, name, mime });
    const dt = new DataTransfer();
    dt.items.add(file);
    const beforeSrc = new Set(gridImages().map((i) => i.currentSrc || i.src));
    const beforeEls = new Set(gridImages());
    // The pasted picture may land in the project grid only: then it is uploaded, never upload it again
    const landed = () => {
      if (promptHasImage()) return "prompt";
      const fresh = gridImages().find((i) => !beforeEls.has(i) && !beforeSrc.has(i.currentSrc || i.src));
      if (!fresh) return null;
      fresh.dataset.fcaUpload = name;
      return "grid";
    };
    box.focus();
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    let where = await waitFor(landed, 10000, 400);
    if (where === "grid") where = (await waitFor(promptHasImage, 3000, 400)) ? "prompt" : "grid";
    if (where === "prompt") return { ok: true, via: "paste" };
    if (where === "grid") return { ok: false, uploaded: true };
    const bar = composer() || box;
    for (const type of ["dragenter", "dragover", "drop"]) {
      bar.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
      await sleep(200);
    }
    where = await waitFor(landed, 10000, 400);
    if (where === "grid") where = (await waitFor(promptHasImage, 3000, 400)) ? "prompt" : "grid";
    if (where === "prompt") return { ok: true, via: "drop" };
    if (where === "grid") return { ok: false, uploaded: true };
    return { ok: false, error: "Flow ignored the pasted picture" };
  }

  /** Removes the pictures still attached to the prompt (Flow keeps the last one after creating). */
  async function clearPromptImages() {
    let removed = 0;
    for (let round = 0; round < 6; round++) {
      const c = composer();
      const thumbs = c ? [...c.querySelectorAll("img")].filter((img) => visible(img) && img.getBoundingClientRect().width < 200) : [];
      if (!thumbs.length) break;
      let box = thumbs[0].parentElement;
      let btn = null;
      for (let i = 0; box && box !== c && i < 5; i++, box = box.parentElement) {
        hover(box);
        btn = [...box.querySelectorAll("button, [role=\"button\"]")].find((b) => /close|cancel|clear|delete|remove|Xóa|Gỡ|Bỏ/i.test(label(b)));
        if (btn) break;
      }
      if (!btn) break;
      await sleep(250);
      press(btn);
      await sleep(600);
      removed++;
    }
    return { ok: !promptHasImage(), removed };
  }

  /** Attaches the uploaded image to the prompt: tile menu ⋮ → "Add to prompt". */
  async function addToPrompt({ name }) {
    if (promptHasImage()) return { ok: true, already: true };
    const tile = await waitFor(() => tileOf(name), 15000);
    if (!tile) return { ok: false, error: 'Could not find the uploaded image in the Flow project' };
    const tried = [];
    const img = tile.matches("img") ? tile : tile.querySelector("img") || tile;
    const r = img.getBoundingClientRect();
    img.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, view: window, button: 2, buttons: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    const viaMenu = await waitFor(() => clickables(/Thêm vào câu lệnh|Add to prompt/i)[0], 4000);
    tried.push(`right-click menu:${viaMenu ? "found" : "not found"}`);
    if (viaMenu) {
      press(viaMenu);
      if (await waitFor(promptHasImage, 8000)) return { ok: true, via: "right-click" };
      tried.push("no image in the prompt after it");
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true }));
    await sleep(300);
    hover(tile);
    tile.querySelectorAll('*').forEach((el, i) => i < 40 && hover(el));
    await sleep(600);
    const more = await waitFor(() => clickables(/more_vert|more_horiz|Tùy chọn|Thêm tùy chọn|More options|Khác/i, tile)[0] || [...tile.querySelectorAll('button')].find((b) => /more_vert|more_horiz/.test(b.textContent || '')), 6000);
    tried.push(`menu button:${more ? JSON.stringify(label(more).slice(0, 30)) : 'not found'}`);
    if (more) {
      press(more);
      const item = await waitFor(() => clickables(/Thêm vào câu lệnh|Add to prompt/i)[0], 6000);
      tried.push(`"add to prompt":${item ? 'found' : 'not found'}`);
      if (item) {
        press(item);
        if (await waitFor(promptHasImage, 8000)) return { ok: true };
        tried.push('no image in the prompt after it');
      } else {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
      }
    }
    // Other way: "+" next to the prompt lists the project's media; pick ours
    const plus = plusButton();
    if (plus) {
      press(plus);
      const base = baseName(name);
      // Our file by name, else the newest picture in the media panel (listed first)
      const pick = await waitFor(
        () =>
          [...document.querySelectorAll('[role="dialog"] *, [role="listbox"] *')].find((el) => el.childElementCount === 0 && (el.textContent || '').includes(base)) ||
          [...document.querySelectorAll('[role="dialog"] img, [role="listbox"] img')].find(visible),
        8000,
      );
      tried.push(`media panel pick:${pick ? 'found' : 'not found'}`);
      if (pick) {
        press(pick.closest('button, [role="button"], [role="option"], li') || pick);
        if (await waitFor(promptHasImage, 8000)) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
          return { ok: true };
        }
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    }
    return { ok: false, error: `Could not add the image to the prompt in Flow (${tried.join('; ')})` };
  }

  // ─── Create and wait ──────────────────────────────────────────

  /** Flow (Google) refusing the image or the result for its content rules. */
  const POLICY_RE = /vi phạm[^.]{0,80}chính sách|chính sách[^.]{0,40}của chúng tôi|không phù hợp|nhạy cảm|violat\w*[^.]{0,60}polic|content polic|policy violation|against our polic|unsafe|harmful|inappropriate/i;
  /** Page text without our own prompt (it may contain such words). */
  const pageTextNoPrompt = () => { const p = norm(promptText()); return p ? pageText().split(p).join(' ') : pageText(); };
  const policyHits = () => (pageTextNoPrompt().match(new RegExp(POLICY_RE.source, 'gi')) || []).length;
  /** The sentence around a refusal that appeared after `before` hits. */
  function policySentence() {
    const text = pageTextNoPrompt();
    const m = text.match(new RegExp(`[^.!?]{0,160}(${POLICY_RE.source})[^.!?]{0,160}`, 'i'));
    return norm(m ? m[0] : 'Flow refused this content');
  }

  const FAIL_RE = /Không thành công|Unsuccessful|Generation failed|Failed to generate|Something went wrong/i;
  // Out of credits, or a usage limit reached (Vietnamese and English wordings Flow uses)
  const CREDIT_RE = /(không đủ|hết|đã dùng hết|vượt quá)[^.]{0,40}(tín dụng|credit)|(tín dụng|credit)[^.]{0,40}(không đủ|đã hết)|(đạt|chạm|vượt)[^.]{0,30}(giới hạn|hạn mức)|(nâng cấp|mua thêm)[^.]{0,30}(tín dụng|credit)|(not enough|out of|insufficient|no more|run out of|buy more|get more)[^.]{0,30}credits?|credits?[^.]{0,30}(exhausted|ran out|limit)|(reached|hit|exceeded)[^.]{0,30}(limit|quota)|quota exceeded/i;

  function failureTiles() {
    return [...document.querySelectorAll('div, section, article')].filter((el) => {
      if (!visible(el) || el.childElementCount > 12) return false;
      const t = el.innerText || '';
      return FAIL_RE.test(t) && t.length < 700 && ![...el.children].some((c) => FAIL_RE.test(c.innerText || ''));
    });
  }

  const videoSrc = (v) => v.currentSrc || v.src || v.querySelector('source')?.src || '';

  /** Pictures / videos of the project grid (not the small ones in the prompt bar). */
  function gridMedia() {
    const c = composer();
    return [...document.querySelectorAll('img, video')]
      .filter((m) => visible(m) && !(c && c.contains(m)) && m.getBoundingClientRect().width >= 80)
      .map((m) => ({ m, key: m.tagName === 'VIDEO' ? videoSrc(m) || m.poster || '' : m.currentSrc || m.src }))
      .filter((x) => x.key);
  }

  /** The grid tile (card) around an element: the first ancestor the size of a card. */
  function boxAround(el) {
    // Never a block holding two tiles: a card has one big picture (or a video and its still)
    // Pictures at different places = different tiles (a video and its still sit at the same place)
    const bigMedia = (n) =>
      new Set(
        [...n.querySelectorAll('img, video')]
          .map((m) => m.getBoundingClientRect())
          .filter((r) => r.width >= 120)
          .map((r) => `${Math.round(r.left / 20)}:${Math.round(r.top / 20)}`),
      ).size;
    let cur = /^(IMG|VIDEO)$/.test(el.tagName) ? el.parentElement : el;
    let last = el;
    for (let i = 0; cur && i < 10; i++, cur = cur.parentElement) {
      if (cur !== el && bigMedia(cur) > 1) return last;
      const r = cur.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 100 && r.width < 900) return cur;
      last = cur;
    }
    return el.parentElement || el;
  }

  /** The grid tile around a picture / video (holds its ⋮ menu). */
  function tileAround(m) {
    let el = m.parentElement;
    for (let i = 0; el && i < 8; i++, el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 100 && el.querySelectorAll('img, video').length <= 3 && (el.querySelector('button, [role="button"]') || i >= 3)) return el;
    }
    return m.parentElement;
  }

  const PCT_RE = /\b(\d{1,3})\s?%/;
  const PLAY_RE = /play_arrow|play_circle|smart_display|videocam/;

  /** Every result card of the project, in page order (newest first in Flow): pictures, videos, cards still working, failed cards. */
  function resultCards() {
    const c = composer();
    const cards = new Set();
    const add = (el) => {
      if (!el || (c && c.contains(el))) return;
      cards.add(boxAround(el));
    };
    gridMedia().forEach((x) => add(x.m));
    failureTiles().forEach(add);
    [...document.querySelectorAll('div, span, p')]
      .filter((el) => el.childElementCount === 0 && visible(el) && /^\s*\d{1,3}\s?%\s*$/.test(el.textContent || ''))
      .forEach(add);
    // Keep the outermost card when one contains another
    const list = [...cards].filter((el) => ![...cards].some((o) => o !== el && o.contains(el)));
    return list.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }

  /** Waits until the project grid has finished loading (same cards for a few seconds, pictures loaded). */
  async function gridSettled() {
    let last = -1;
    let stableSince = Date.now();
    const end = Date.now() + 25000;
    while (Date.now() < end) {
      const n = resultCards().length;
      const loaded = gridMedia().every((x) => x.m.tagName === 'VIDEO' || x.m.complete);
      if (n !== last) {
        last = n;
        stableSince = Date.now();
      } else if (loaded && Date.now() - stableSince > 3000) {
        return { ok: true, cards: n };
      }
      await sleep(500);
    }
    return { ok: true, cards: last };
  }

  function snapshot() {
    document.querySelectorAll('[data-fca-gen], [data-fca-result], [data-fca-old]').forEach((el) => {
      delete el.dataset.fcaGen;
      delete el.dataset.fcaResult;
      delete el.dataset.fcaOld;
    });
    seenSince = 0;
    const cards = resultCards();
    cards.forEach((c) => (c.dataset.fcaOld = '1'));
    const keys = gridMedia().map((x) => {
      x.m.dataset.fcaOld = '1';
      return x.key.slice(0, 400);
    });
    return {
      cards: cards.length,
      keys,
      credit: CREDIT_RE.test(pageText()),
      policy: policyHits(),
      at: Date.now(),
    };
  }

  /**
   * The round arrow (→) at the right end of the prompt bar. Looked for on the whole page, next to the
   * prompt box (the bar's own block may not hold it), never the ✨ switch or the × of the box.
   */
  function createButton() {
    const box = promptBox();
    const br = box ? box.getBoundingClientRect() : null;
    const near = (b) => {
      if (!br) return true;
      const r = b.getBoundingClientRect();
      return r.top < br.bottom + 120 && r.bottom > br.top - 40 && r.left > br.left;
    };
    const buttons = [...document.querySelectorAll('button, [role="button"]')].filter((b) => visible(b) && near(b));
    const icon = (b) => norm(b.textContent);
    const named =
      buttons.find((b) => /^(arrow_forward|arrow_upward|send)\b/.test(icon(b)) || /\b(arrow_forward|arrow_upward)\b/.test(icon(b))) ||
      buttons.find((b) => /^(Tạo|Create|Generate|Gửi|Send|Submit)\b/i.test(norm(b.getAttribute('aria-label') || '')));
    if (named) return named;
    const right = buttons
      .filter((b) => !/more_vert|close|add\b|auto_awesome|magic|sparkle|wand|flash|spark|Nano Banana|Imagen|\bx[1-4]\b/i.test(icon(b) + ' ' + (b.getAttribute('aria-label') || '')))
      .sort((x, y) => y.getBoundingClientRect().right - x.getBoundingClientRect().right);
    return right[0] || null;
  }


  async function submit() {
    const btn = await waitFor(() => {
      const b = createButton();
      return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
    }, 10000);
    const creditBefore = CREDIT_RE.test(pageText());
    const cardsBefore = resultCards().length;
    const promptBefore = norm(promptText());
    const started = () => resultCards().length > cardsBefore || (promptBefore && !norm(promptText())) || [...document.querySelectorAll('div, span')].some((el) => el.childElementCount === 0 && visible(el) && /^\s*\d{1,3}\s?%\s*$/.test(el.textContent || ''));
    // The picture added to the prompt may still be loading (the button looks ready but Flow ignores
    // the click): wait for it before the one click
    await waitFor(() => { const c = composer(); return !c || [...c.querySelectorAll('img')].every((i) => i.complete); }, 15000, 500);
    await sleep(2000);
    // Click ONCE only: every click that Flow takes costs credits. Flow first shows a grey card and only
    // later the %, so wait long enough before deciding that nothing happened (no second click ever).
    const b = createButton() || btn;
    if (b && !started()) {
      press(b);
      await waitFor(started, 25000, 500);
    }
    if (!started() && !btn) return { ok: false, error: 'The Create button in Flow is not available' };
    await sleep(1500);
    const clicked = btn ? `${btn.tagName.toLowerCase()} "${label(btn).slice(0, 40)}" at x=${Math.round(btn.getBoundingClientRect().left)}` : 'none';
    if (!started()) {
      // Flow did nothing: say why if it shows a message (credits, limits…)
      const toast = [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live]')].map((el) => norm(el.innerText)).filter(Boolean).join(' | ').slice(0, 200);
      if (CREDIT_RE.test(toast)) return { ok: false, credits: true, error: toast };
      return { ok: true, started: false, clicked, toast };
    }
    if (!creditBefore && CREDIT_RE.test(pageText())) return { ok: false, credits: true, error: 'Flow says there are not enough credits' };
    return { ok: true, started: true, clicked };
  }

  /** The picture / video of a card (the card itself when it is one). */
  const mediaOf = (card, tag) =>
    card.matches(tag || 'img, video') ? card : tag ? card.querySelector(tag) : card.querySelector('video') || card.querySelector('img');

  /** Cards that were not on the page when Create was clicked (newest first). */
  function newCards(before) {
    const oldKeys = new Set(before.keys || []);
    const keysOf = (card) => [...(card.matches('img, video') ? [card] : []), ...card.querySelectorAll('img, video')].map((m) => (m.tagName === 'VIDEO' ? videoSrc(m) || m.poster || '' : m.currentSrc || m.src).slice(0, 400));
    return resultCards().filter(
      (c) => !c.closest('[data-fca-old]') && !c.querySelector('[data-fca-old]') && !keysOf(c).some((k) => k && oldKeys.has(k)),
    );
  }

  /** Since when our card has looked finished (no %), to be sure it really is. */
  let seenSince = 0;

  /**
   * After Create: Flow adds ONE new card at the start of the grid — that one is ours. It shows a %
   * while Flow works, then the picture with ▶ when done, or "Unsuccessful". Older cards are never
   * taken, even if Flow redraws them.
   */
  function poll({ before }) {
    if (CREDIT_RE.test(pageText()) && !before.credit) return { status: 'credits' };
    if (policyHits() > (before.policy || 0) && resultCards().length <= before.cards) {
      return { status: 'failed', refused: true, reason: policySentence().slice(0, 600) };
    }
    let mine = document.querySelector('[data-fca-gen="1"]');
    if (mine && !visible(mine)) {
      // Flow redrew the card (e.g. % → finished video): find it again
      delete mine.dataset.fcaGen;
      mine = null;
    }
    if (!mine) {
      mine = newCards(before)[0];
      if (!mine) return { status: 'working', progress: null, cards: resultCards().length };
      mine.dataset.fcaGen = '1';
    }
    const text = mine.innerText || '';
    if (FAIL_RE.test(text)) {
      const reason = norm(text).replace(/\b(refresh|undo|delete|replay|restart_alt|more_vert|warning|error)\b/gi, '').trim().slice(0, 600);
      return { status: 'failed', refused: POLICY_RE.test(reason), reason };
    }
    const pct = (text.match(PCT_RE) || [])[1];
    if (pct) {
      seenSince = 0;
      return { status: 'working', progress: Number(pct) };
    }
    const media = mediaOf(mine);
    if (!media) {
      // Not a picture card (e.g. the % box Flow replaced): take the new card that has the picture
      const withMedia = newCards(before).find((c) => mediaOf(c));
      if (withMedia && withMedia !== mine) {
        delete mine.dataset.fcaGen;
        withMedia.dataset.fcaGen = '1';
      }
      return { status: 'working', progress: null };
    }
    if (!seenSince) seenSince = Date.now();
    const looksVideo = media.tagName === 'VIDEO' || PLAY_RE.test(text);
    // A finished video: ▶ on the card, or the card stayed without % for a while (and not right after Create)
    if ((looksVideo && Date.now() - seenSince > 2000) || (Date.now() - seenSince > 10000 && Date.now() - before.at > 20000)) {
      media.dataset.fcaResult = '1';
      return { status: 'done', src: media.tagName === 'VIDEO' ? videoSrc(media) || null : null };
    }
    return { status: 'working', progress: null };
  }


  const closeMenus = async () => {
    for (let i = 0; i < 3; i++) {
      for (const t of [document.activeElement, document.body, document]) {
        t?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
      }
      await sleep(250);
    }
  };

  const videoSizes = () => clickables(/\b(270p|360p|720p|1080p)\b|GIF|Kích thước gốc|Original size/i).filter((el) => !/Video\s*·/.test(label(el)));

  /** Is this card a video? ▶ / <video> on it, else its ⋮ → Download menu offers video sizes (GIF, 360p…). */
  async function isVideoCard(card) {
    if (mediaOf(card, 'video') || PLAY_RE.test(card.innerText || '')) return true;
    const media = mediaOf(card, 'img');
    if (!media) return false;
    const tile = tileAround(media);
    hover(tile);
    tile.querySelectorAll('*').forEach((el, i) => i < 40 && hover(el));
    await sleep(500);
    const more = await waitFor(() => clickables(/more_vert|more_horiz|Tùy chọn|Thêm tùy chọn|More options/i, tile)[0], 3000);
    if (!more) return false;
    press(more);
    const download = await waitFor(() => clickables(/Tải xuống|Download/i).find((el) => !tile.contains(el)), 3000);
    let yes = false;
    if (download) {
      hover(download);
      yes = !!(await waitFor(() => videoSizes()[0], 2500));
    }
    await closeMenus();
    return yes;
  }

  /**
   * In a project opened again (Retry): the video made there earlier. One project = one post, so the
   * video in it belongs to that post. Marks it for startDownload.
   */
  async function findVideo() {
    document.querySelectorAll('[data-fca-result]').forEach((el) => delete el.dataset.fcaResult);
    const text = pageText();
    if (CREDIT_RE.test(text) && !promptBox()) return { status: 'none' };
    const cards = resultCards();
    if (cards.some((c) => PCT_RE.test(c.innerText || ''))) return { status: 'working' };
    for (const card of cards.slice(0, 8)) {
      if (FAIL_RE.test(card.innerText || '')) continue;
      if (await isVideoCard(card)) {
        const media = mediaOf(card);
        if (!media) continue;
        media.dataset.fcaResult = '1';
        return { status: 'done', src: media.tagName === 'VIDEO' ? videoSrc(media) || null : null };
      }
    }
    return { status: cards.some((c) => FAIL_RE.test(c.innerText || '')) ? 'failed' : 'none' };
  }

  /** Like the user: ⋮ on the new video → Download → original size (360p). Chrome then downloads it. */
  async function startDownload() {
    const m = document.querySelector('[data-fca-result="1"]');
    if (!m) return { ok: false, error: 'Could not find the new video in Flow' };
    const tile = tileAround(m);
    hover(tile);
    tile.querySelectorAll('*').forEach((el, i) => i < 40 && hover(el));
    await sleep(600);
    const menuDownload = () => clickables(/^(download\s*)?(Tải xuống|Download)\b/i).find((el) => !tile.contains(el)) || clickables(/Tải xuống|Download/i).find((el) => !tile.contains(el));
    let download = null;
    // 1. The ⋮ menu of the tile (its buttons may only show on a real hover: other ways below)
    const more = await waitFor(() => clickables(/more_vert|more_horiz|Tùy chọn|Thêm tùy chọn|More options/i, tile)[0], 4000);
    if (more) {
      press(more);
      download = await waitFor(menuDownload, 5000);
    }
    // 2. Right-click on the video: Flow opens the same menu (Yêu thích, Tải xuống…)
    if (!download) {
      const r = m.getBoundingClientRect();
      m.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, button: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      download = await waitFor(menuDownload, 5000);
    }
    // 3. The download icon on the tile itself
    if (!download) download = clickables(/^download$|Tải xuống|Download/i, tile)[0] || null;
    if (!download) return { ok: false, error: 'Could not open the menu (⋮) of the new video in Flow' };
    hover(download);
    press(download);
    const size = await waitFor(
      () =>
        clickables(/Kích thước gốc|Original size/i)[0] || clickables(/\b360p\b/i).find((el) => !/Video\s*·/.test(label(el))),
      6000,
    );
    // Some Download buttons save the file at once (no size list): the background watches Chrome's download
    if (size) press(size);
    return { ok: true, direct: !size };
  }


  /** Reads the video file (same-origin or blob address); the background tries other addresses itself. */
  async function readVideo({ src }) {
    try {
      const res = await fetch(src, { credentials: 'include' });
      if (!res.ok) return { error: `HTTP ${res.status}` };
      const blob = await res.blob();
      const b64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] || '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      return { b64, mime: blob.type || 'video/mp4', size: blob.size };
    } catch (e) {
      return { error: String(e?.message || e) };
    }
  }

  window.__fcaFlow = { v: VERSION, say, state, newProject, checkSettings, setMode, uploadImage, setPrompt, addToPrompt, clearPromptImages, pasteImage, gridSettled, snapshot, submit, poll, findVideo, startDownload, readVideo, promptHasImage: () => promptHasImage() };
})();
