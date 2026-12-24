// Runs inside a Meta Business Suite bulk tab of the user's own logged-in browser ("Bulk schedule
// posts" for photos, "Bulk upload videos" for videos). It only fills the form the way the user would
// by hand (files, captions, times) and shows a small panel. It never presses "Post" / "Đăng": the user
// checks everything and posts. The background worker calls these one by one (window.__fcaMeta).
(() => {
  if (window.__fcaMeta) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').normalize('NFC').replace(/\s+/g, ' ').trim();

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
  const inPanel = (el) => !!el.closest?.('#fca-meta-panel');
  const rect = (el) => el.getBoundingClientRect();
  const midY = (el) => rect(el).top + rect(el).height / 2;

  function clickables(re, root = document) {
    return [...root.querySelectorAll('button, [role="button"], [role="menuitem"], [role="option"], [role="tab"], [role="radio"], a')]
      .filter((el) => visible(el) && !inPanel(el) && re.test(label(el)));
  }

  function press(el) {
    el.scrollIntoView?.({ block: 'center', inline: 'center' });
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window }));
    }
    el.click();
  }

  const escape = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));

  // ─── Text ────────────────────────────────────────────────────

  /** The caption boxes of the rows, top to bottom (textareas or rich-text editors). */
  function textBoxes() {
    return [...document.querySelectorAll('textarea, [contenteditable="true"]')]
      .filter((el) => visible(el) && !inPanel(el) && rect(el).width > 200 && !el.closest('[role="dialog"] [role="listbox"]'))
      .sort((a, b) => rect(a).top - rect(b).top);
  }

  const textOf = (el) => norm(el?.value ?? el?.innerText ?? el?.textContent ?? '');

  /** Types into an input or editor the way React sees it (selects what is there first). */
  async function typeInto(el, text) {
    el.focus();
    await sleep(120);
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      el.select?.();
      if (!document.execCommand('insertText', false, text) || el.value !== text) {
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
        setter?.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }
    document.execCommand('selectAll', false);
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(300);
    if (!textOf(el).includes(norm(text).slice(0, 30))) document.execCommand('insertText', false, text);
  }

  async function setCaption(box, text) {
    await typeInto(box, text);
    return waitFor(() => textOf(box).includes(norm(text).slice(0, 30)), 3000, 200);
  }

  // ─── Files ───────────────────────────────────────────────────

  function b64ToFile({ b64, name, mime }) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: mime });
  }

  function setFiles(input, files) {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const caughtInput = () => document.querySelector('input[type="file"][data-fca-picker="1"]');

  /** Clicks a button that opens the file picker and returns the <input> the picker handed over. */
  async function pickerFrom(button) {
    document.querySelectorAll('input[data-fca-picker]').forEach((i) => delete i.dataset.fcaPicker);
    const before = new Set(document.querySelectorAll('input[type="file"]'));
    document.documentElement.dataset.fcaCatchPicker = '1';
    try {
      press(button);
      await sleep(900);
      // Some buttons open a small menu first
      const upload = clickables(/Tải lên từ máy tính|Upload from computer|Tải ảnh\/video lên|Upload photo|Upload video/i)[0];
      if (upload) {
        press(upload);
        await sleep(700);
      }
      return await waitFor(() => caughtInput() || [...document.querySelectorAll('input[type="file"]')].find((i) => !before.has(i)), 5000, 250);
    } finally {
      delete document.documentElement.dataset.fcaCatchPicker;
    }
  }

  const imagesNear = (box) => [...document.querySelectorAll('img, video')].filter((el) => visible(el) && !inPanel(el) && rect(el).width >= 30 && Math.abs(midY(el) - midY(box)) < 70).length;

  // ─── Times ───────────────────────────────────────────────────

  const p2 = (n) => String(n).padStart(2, '0');
  const dateText = (d) => `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
  const timeText = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;

  const SCHED_RE = /^(Lên lịch|Schedule)$/i;

  /** The open scheduling popup (the box with "Lên lịch" / "Ngày và giờ"). `stale` = row buttons that already read "Lên lịch". */
  function schedulePopup(stale = new Set()) {
    const tab = clickables(SCHED_RE).find((el) => rect(el).width < 400 && !stale.has(el));
    if (tab) {
      let box = tab;
      for (let i = 0; i < 15 && box.parentElement; i++) {
        box = box.parentElement;
        if ([...box.querySelectorAll('input')].filter(visible).length >= 2) return box;
      }
    }
    // Otherwise any open dialog with the date and time boxes
    return [...document.querySelectorAll('[role="dialog"]')].find((d) => !inPanel(d) && [...d.querySelectorAll('input')].filter(visible).length >= 2) || null;
  }

  /** What the page's inputs look like, so a failure says what was there. */
  const inputsInfo = (root = document) => [...root.querySelectorAll('input')]
    .filter((i) => visible(i) && !inPanel(i))
    .slice(0, 6)
    .map((i) => `[${i.getAttribute('aria-label') || i.placeholder || i.type}=${i.value}]`)
    .join(' ');

  /** True if the box text means the same day ("25/12/2026", "25 December, 2026", "25 tháng 12, 2026"…). */
  function sameDay(text, d) {
    const t = norm(text);
    if (t === dateText(d)) return true;
    const nums = t.match(/\d+/g) || [];
    if (nums.includes(String(d.getFullYear())) && nums.map(Number).includes(d.getDate())) {
      const p = Date.parse(t.replace(',', ''));
      if (!Number.isNaN(p)) return new Date(p).getMonth() === d.getMonth();
      return nums.map(Number).includes(d.getMonth() + 1);
    }
    return false;
  }

  /** True if the box text means the same time ("03:05", "3:05", "3:05 AM", "15:05", "3:05 CH"…). */
  function sameTime(text, d) {
    const m = norm(text).match(/(\d{1,2}):(\d{2})\s*(AM|PM|SA|CH)?/i);
    if (!m) return false;
    let h = Number(m[1]);
    const pm = /PM|CH/i.test(m[3] || '');
    const am = /AM|SA/i.test(m[3] || '');
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    return h === d.getHours() && Number(m[2]) === d.getMinutes();
  }

  const key = (el, k) => {
    const code = k === 'Enter' ? 'Enter' : k === 'Tab' ? 'Tab' : /\d/.test(k) ? `Digit${k}` : k;
    for (const type of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(type, { key: k, code, bubbles: true, cancelable: true }));
  };

  /** Types key by key, for masked boxes that ignore a pasted value. */
  async function typeKeys(el, text) {
    el.focus();
    el.select?.();
    await sleep(80);
    for (const ch of text) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, code: /\d/.test(ch) ? `Digit${ch}` : '', bubbles: true, cancelable: true }));
      document.execCommand('insertText', false, ch);
      el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
      await sleep(60);
    }
  }

  /** Sets the time: one "HH:MM" box, or separate hour and minute boxes. */
  async function setTimeBoxes(inputs, dateInput, d) {
    const rest = inputs.filter((i) => i !== dateInput);
    const one = rest.find((i) => /\d{1,2}:\d{2}/.test(i.value) || /giờ|time/i.test(i.getAttribute('aria-label') || '')) || (rest.length === 1 ? rest[0] : null);
    const pieces = rest.filter((i) => /^\d{1,2}$/.test(i.value.trim()));
    if (!one && pieces.length >= 2) {
      await typeInto(pieces[0], p2(d.getHours()));
      if (pieces[0].value !== p2(d.getHours()) && Number(pieces[0].value) !== d.getHours()) await typeKeys(pieces[0], p2(d.getHours()));
      await typeInto(pieces[1], p2(d.getMinutes()));
      if (Number(pieces[1].value) !== d.getMinutes()) await typeKeys(pieces[1], p2(d.getMinutes()));
      key(pieces[1], 'Tab');
      return Number(pieces[0].value) === d.getHours() && Number(pieces[1].value) === d.getMinutes();
    }
    if (!one) return false;
    const want = timeText(d);
    await typeInto(one, want);
    key(one, 'Enter');
    await sleep(300);
    if (!sameTime(one.value, d)) {
      await typeKeys(one, want);
      key(one, 'Enter');
      await sleep(300);
    }
    if (!sameTime(one.value, d)) {
      // A time list may have opened: pick the matching entry
      const opt = clickables(new RegExp(`^0?${d.getHours()}:${p2(d.getMinutes())}$`))[0];
      if (opt) {
        press(opt);
        await sleep(300);
      }
    }
    key(one, 'Tab');
    await sleep(200);
    return sameTime(one.value, d);
  }

  async function setRowTime(button, at) {
    const d = new Date(at);
    // Row buttons that already read "Lên lịch" (rows done before) are not the menu entry
    const stale = new Set(clickables(SCHED_RE));
    press(button);
    const entry = await waitFor(() => clickables(SCHED_RE).find((el) => rect(el).width < 400 && !stale.has(el) && el !== button), 4000, 200);
    if (!entry) return { ok: false, error: 'the schedule menu did not open' };
    press(entry);
    await sleep(400);
    const popup = await waitFor(() => schedulePopup(stale), 5000, 200);
    if (!popup) return { ok: false, error: `the date and time boxes did not appear ${inputsInfo()}` };
    const inputs = [...popup.querySelectorAll('input')].filter(visible);
    const dateInput = inputs.find((i) => /\d{4}/.test(i.value) || /ngày|date/i.test(i.getAttribute('aria-label') || '')) || inputs[0];
    if (!dateInput) return { ok: false, error: 'date box not found' };
    await typeInto(dateInput, dateText(d));
    key(dateInput, 'Enter');
    await sleep(400);
    const timeOk = await setTimeBoxes([...popup.querySelectorAll('input')].filter(visible), dateInput, d);
    const good = sameDay(dateInput.value, d) && timeOk;
    const info = inputsInfo(popup);
    const update = clickables(/^(Cập nhật|Update|Lưu|Save|Xong|Done|Áp dụng|Apply|Lên lịch bài viết|Schedule post)$/i).filter((b) => popup.contains(b))[0];
    if (update) press(update);
    await sleep(700);
    // Close the popup before the next row
    if (schedulePopup(stale)) {
      escape();
      await sleep(300);
    }
    await waitFor(() => !schedulePopup(stale), 2000, 200);
    if (!good) return { ok: false, error: `the boxes show ${info}${update ? '' : ' (no Update button)'}` };
    return { ok: true };
  }

  // ─── Photo posts: "Lên lịch cho hàng loạt bài viết" ──────────

  const isBulkPosts = () => /bulk_post_composer/.test(location.href);
  const addRowButton = () => clickables(/^(\+\s*)?(Thêm bài viết|Add post)$/i)[0];

  /** The buttons of a row: everything clickable in the caption box's band. */
  function rowButtons(box) {
    const top = rect(box).top - 20;
    const bottom = rect(box).bottom + 20;
    return [...document.querySelectorAll('button, [role="button"], [role="combobox"]')].filter((el) => visible(el) && !inPanel(el) && midY(el) > top && midY(el) < bottom);
  }

  const MEDIA_RE = /Thêm ảnh|Add photo|ảnh\/video|photo\/video/i;

  /** The row's "Thêm ảnh/video" button: a real button if there is one, else the element showing that text. */
  function addMediaButton(box) {
    const top = rect(box).top - 40;
    const bottom = rect(box).bottom + 40;
    const inBand = (el) => visible(el) && !inPanel(el) && midY(el) > top && midY(el) < bottom && rect(el).right <= rect(box).left + 10;
    const btn = rowButtons(box).find((b) => MEDIA_RE.test(label(b)));
    if (btn) return btn;
    const texts = [...document.querySelectorAll('div, span, label, a')]
      .filter((el) => inBand(el) && MEDIA_RE.test(norm(el.textContent)) && norm(el.textContent).length < 40)
      .sort((a, b) => norm(a.textContent).length - norm(b.textContent).length || el2area(a) - el2area(b));
    const t = texts[0];
    if (!t) return null;
    return t.closest('button, [role="button"], [tabindex], label') || t;
  }
  const el2area = (el) => rect(el).width * rect(el).height;

  async function waitReady() {
    const ok = await waitFor(() => (isBulkPosts() ? textBoxes().length > 0 : clickables(/Thêm video|Add video/i).length > 0), 45000, 500);
    return { ok: Boolean(ok), url: location.href };
  }

  /** Makes the table have exactly n rows ("Thêm bài viết" / the bin of the last rows). */
  async function setRowCount({ n }) {
    for (let i = 0; i < 60 && textBoxes().length < n; i++) {
      const add = addRowButton();
      if (!add) break;
      const before = textBoxes().length;
      press(add);
      await waitFor(() => textBoxes().length > before, 3000, 200);
    }
    for (let i = 0; i < 60 && textBoxes().length > n; i++) {
      const boxes = textBoxes();
      const last = boxes[boxes.length - 1];
      const bin = rowButtons(last).filter((b) => rect(b).left > rect(last).right).sort((a, b) => rect(b).left - rect(a).left)[0];
      if (!bin) break;
      press(bin);
      await waitFor(() => textBoxes().length < boxes.length, 3000, 200);
      const confirm = clickables(/^(Xóa|Delete|Remove)$/i)[0];
      if (confirm && textBoxes().length >= boxes.length) press(confirm);
      await sleep(300);
    }
    return { rows: textBoxes().length };
  }

  /** Fills row i: photo, caption, time. */
  async function fillPostRow({ index, caption, at, media }) {
    const out = { index, media: null, caption: null, time: null };
    let box = textBoxes()[index];
    if (!box) return { ...out, error: 'row not found' };
    box.scrollIntoView({ block: 'center' });
    await sleep(300);

    if (media?.b64) {
      const before = imagesNear(box);
      const add = addMediaButton(box);
      if (!add) out.media = `button not found (row has: ${rowButtons(box).map((b) => label(b).slice(0, 20)).join(' | ') || 'nothing'})`;
      else {
        const input = await pickerFrom(add);
        if (!input) out.media = 'file picker not caught';
        else {
          setFiles(input, [b64ToFile(media)]);
          box = textBoxes()[index];
          out.media = (await waitFor(() => imagesNear(textBoxes()[index]) > before, 20000, 500)) ? 'ok' : 'not shown';
        }
      }
      escape();
      await sleep(400);
    }

    box = textBoxes()[index];
    out.caption = (await setCaption(box, caption)) ? 'ok' : 'not taken';

    if (at) {
      box = textBoxes()[index];
      const btn = rowButtons(box).filter((b) => rect(b).left > rect(box).right).find((b) => /Đăng ngay|Lên lịch|Publish now|Schedule|\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}/i.test(label(b)));
      if (!btn) out.time = 'button not found';
      else {
        const r = await setRowTime(btn, at);
        out.time = r.ok ? 'ok' : r.error;
      }
      escape();
      await sleep(300);
    }
    return out;
  }

  // ─── Videos: "Tải hàng loạt thước phim lên" ──────────────────

  async function addVideos({ files }) {
    const button = clickables(/Thêm video|Add video/i).sort((a, b) => rect(b).width - rect(a).width)[0];
    if (!button) return { ok: false, error: '"Thêm video" not found' };
    const input = await pickerFrom(button);
    if (!input) return { ok: false, error: 'file picker not caught' };
    setFiles(input, files.map(b64ToFile));
    const rows = await waitFor(() => textBoxes().length >= files.length && textBoxes(), 60000, 1000);
    return { ok: true, rows: rows ? rows.length : textBoxes().length };
  }

  /** Fills video row i (top to bottom, in the order the files were added): description and time. */
  async function fillVideoRow({ index, caption, at }) {
    const out = { index, caption: null, time: null };
    let box = textBoxes()[index];
    if (!box) return { ...out, caption: 'box not found' };
    box.scrollIntoView({ block: 'center' });
    await sleep(200);
    out.caption = (await setCaption(box, caption)) ? 'ok' : 'not taken';
    if (at) {
      box = textBoxes()[index];
      const btn = rowButtons(box)
        .filter((b) => rect(b).left > rect(box).right - 10)
        .find((b) => /Đăng ngay|Lên lịch|Tùy chọn lên lịch|Publish now|Schedule|\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}/i.test(label(b)));
      if (!btn) out.time = 'button not found';
      else {
        const r = await setRowTime(btn, at);
        out.time = r.ok ? 'ok' : r.error;
      }
      escape();
      await sleep(300);
    }
    return out;
  }

  // ─── Panel ───────────────────────────────────────────────────

  /** The panel at the top right: what was filled, the times, and each comment to copy. */
  function showPanel({ title, rows, notes }) {
    document.getElementById('fca-meta-panel')?.remove();
    const box = document.createElement('div');
    box.id = 'fca-meta-panel';
    box.style.cssText =
      'position:fixed;top:64px;right:16px;z-index:2147483647;width:340px;max-height:80vh;overflow:auto;background:#fff;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18);padding:14px;font:13px/1.45 system-ui,sans-serif;color:#0f172a';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px';
    head.innerHTML = '<b>Finnish Content Assistant</b>';
    const x = document.createElement('button');
    x.textContent = '×';
    x.style.cssText = 'border:0;background:none;font-size:18px;cursor:pointer;color:#64748b';
    x.onclick = () => box.remove();
    head.appendChild(x);
    box.appendChild(head);
    const intro = document.createElement('div');
    intro.style.marginBottom = '8px';
    intro.textContent = title;
    box.appendChild(intro);
    for (const note of notes || []) {
      const p = document.createElement('div');
      p.textContent = note.text;
      p.style.cssText = `font-size:12px;color:${note.ok ? '#047857' : '#b91c1c'}`;
      box.appendChild(p);
    }
    rows.forEach((r, i) => {
      const item = document.createElement('div');
      item.style.cssText = 'border-top:1px solid #e2e8f0;padding:6px 0';
      const when = r.at ? new Date(r.at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      const line = document.createElement('div');
      line.innerHTML = `<b>${i + 1}.</b> ${when ? `<b>${when}</b> · ` : ''}`;
      const status = document.createElement('span');
      status.textContent = r.status || '';
      status.style.color = r.problem ? '#b91c1c' : '#047857';
      line.appendChild(status);
      item.appendChild(line);
      if (r.comment) {
        const copy = document.createElement('button');
        copy.textContent = 'Copy comment';
        copy.style.cssText = 'margin-top:4px;border:0;background:#2563eb;color:#fff;border-radius:6px;padding:3px 10px;cursor:pointer;font-size:12px';
        copy.onclick = async () => {
          await navigator.clipboard.writeText(r.comment).catch(() => undefined);
          copy.textContent = 'Copied ✓';
        };
        item.appendChild(copy);
      }
      box.appendChild(item);
    });
    document.body.appendChild(box);
    return { ok: true };
  }

  window.__fcaMeta = { waitReady, setRowCount, fillPostRow, addVideos, fillVideoRow, showPanel };
})();
