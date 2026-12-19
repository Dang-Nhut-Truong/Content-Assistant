// Translates text with the browser's built-in translator (Translator API, Chrome 138+): free, on
// this computer, no AI service. The background worker opens this page during a collection run and
// sends it text to translate. The first time a language pair is used Chrome downloads it, which
// needs one click on the page (a browser rule): the worker then brings this tab to the front.

const statusEl = document.getElementById('status');
const allowBtn = document.getElementById('allow');
const progressEl = document.getElementById('progress');

const translators = new Map(); // "es>fi" → Translator
let detector = null;
let pending = null; // { kind: 'detector' | 'translator', source, target, sample } waiting for the click
let lastSource = null; // source language of the last successful prepare

const setStatus = (text) => { statusEl.textContent = text; };
const base = (code) => String(code || '').toLowerCase().split(/[-_]/)[0];
const languageName = (code) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
};

async function detectLanguage(sample) {
  if (!('LanguageDetector' in self) || !sample?.trim()) return null;
  try {
    if (!detector) {
      if ((await LanguageDetector.availability()) !== 'available') return null;
      detector = await LanguageDetector.create();
    }
    const [best] = await detector.detect(sample.slice(0, 2000));
    return best && best.confidence > 0.4 && best.detectedLanguage !== 'und' ? base(best.detectedLanguage) : null;
  } catch {
    return null;
  }
}

async function createTranslator(source, target) {
  const key = `${source}>${target}`;
  if (translators.has(key)) return translators.get(key);
  const t = await Translator.create({
    sourceLanguage: source,
    targetLanguage: target,
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => {
        progressEl.style.width = `${Math.round(e.loaded * 100)}%`;
        setStatus(`Downloading the ${languageName(source)} → ${languageName(target)} translator… ${Math.round(e.loaded * 100)}%`);
      });
    },
  });
  translators.set(key, t);
  return t;
}

/** Works out the source language and checks the pair is ready (or needs the one-time click). */
async function prepare({ source, target, sample }) {
  if (!('Translator' in self)) {
    return { error: 'This browser has no built-in translator. Update Chrome (version 138 or newer), or choose another translator in the app.' };
  }
  target = base(target) || 'fi';
  source = base(source);
  if (!source || source === 'auto') {
    // Chrome's language detector is downloaded once too, after a click
    if (!detector && 'LanguageDetector' in self) {
      const a = await LanguageDetector.availability().catch(() => 'unavailable');
      if (a === 'downloadable' || a === 'downloading') return askClick({ kind: 'detector', target, sample }, 'Allow Chrome to download its language detector');
    }
    source = (await detectLanguage(sample)) || 'en';
  }
  if (source === target) return ready(source, { same: true });
  if (translators.has(`${source}>${target}`)) return ready(source);
  const availability = await Translator.availability({ sourceLanguage: source, targetLanguage: target });
  if (availability === 'unavailable') {
    return { error: `Chrome cannot translate ${languageName(source)} into ${languageName(target)}.` };
  }
  if (availability === 'available') {
    await createTranslator(source, target);
    return ready(source);
  }
  // Not downloaded yet: Chrome only downloads after a click on the page
  return askClick({ kind: 'translator', source, target, sample }, `Allow Chrome to download the ${languageName(source)} → ${languageName(target)} translator`);
}

function ready(source, extra = {}) {
  lastSource = source;
  pending = null;
  return { ok: true, source, ...extra };
}

function askClick(what, label) {
  pending = what;
  lastSource = null;
  allowBtn.hidden = false;
  allowBtn.textContent = label;
  setStatus('One click needed: Chrome downloads this once, then works without asking.');
  return { needsClick: true };
}

allowBtn.addEventListener('click', async () => {
  if (!pending) return;
  allowBtn.disabled = true;
  try {
    const p = pending;
    if (p.kind === 'detector') {
      setStatus('Downloading the language detector…');
      detector = await LanguageDetector.create();
      allowBtn.hidden = true;
      // Now the language is known: the translator itself may need one more click
      await prepare({ source: 'auto', target: p.target, sample: p.sample });
    } else {
      await createTranslator(p.source, p.target);
      allowBtn.hidden = true;
      ready(p.source);
    }
    if (!pending) {
      setStatus('Translator ready. Going back to the collection…');
      progressEl.style.width = '100%';
    }
  } catch (e) {
    setStatus(`Chrome could not prepare the translator: ${e.message || e}`);
  } finally {
    allowBtn.disabled = false;
  }
});

/** Markers the app uses in plain-text articles; they are kept and only the words are translated. */
const PREFIX = /^(\s*(?:#{1,6}\s+|[•\-*–]\s+|>\s+|\d{1,3}[.)]\s+)?)([\s\S]*)$/;

async function translateText({ source, target, text }) {
  source = base(source);
  target = base(target) || 'fi';
  if (source === target) return { text };
  const t = translators.get(`${source}>${target}`);
  if (!t) return { error: 'The translator is not ready' };
  const lines = String(text).split('\n');
  const out = [];
  for (const line of lines) {
    const [, prefix, body] = line.match(PREFIX);
    if (!/\p{L}/u.test(body)) {
      out.push(line);
      continue;
    }
    out.push(prefix + (await t.translate(body)));
  }
  return { text: out.join('\n') };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('tr-')) return false;
  const work =
    msg.type === 'tr-prepare'
      ? prepare(msg)
      : msg.type === 'tr-ready'
        ? Promise.resolve(lastSource && !pending ? { ok: true, source: lastSource } : { ok: false })
        : msg.type === 'tr-translate'
          ? (setStatus('Translating…'), translateText(msg))
          : Promise.resolve({ error: 'Unknown request' });
  work
    .then((r) => {
      if (msg.type === 'tr-translate') setStatus('Ready.');
      sendResponse(r);
    })
    .catch((e) => sendResponse({ error: String(e?.message || e) }));
  return true; // answered asynchronously
});
