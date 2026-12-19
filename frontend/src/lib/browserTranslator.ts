/**
 * The browser's built-in translator (Translator API, Chrome 138+): free, runs on this computer,
 * no AI service. Used when "Chrome built-in translator" is chosen, from a click on the post page.
 * The first time a language is used Chrome downloads it, which it only allows right after a click.
 */

interface TranslatorLike {
  translate(text: string): Promise<string>;
}
interface DetectorLike {
  detect(text: string): Promise<{ detectedLanguage: string; confidence: number }[]>;
}
type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
interface TranslatorStatic {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Availability>;
  create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: EventTarget) => void }): Promise<TranslatorLike>;
}
interface DetectorStatic {
  availability(): Promise<Availability>;
  create(): Promise<DetectorLike>;
}

const g = globalThis as unknown as { Translator?: TranslatorStatic; LanguageDetector?: DetectorStatic };

export const BROWSER_ENGINE = 'browser';

export const browserTranslatorSupported = () => typeof g.Translator !== 'undefined';

const base = (code?: string | null) => String(code ?? '').toLowerCase().split(/[-_]/)[0];
const translators = new Map<string, TranslatorLike>();
let detector: DetectorLike | null = null;

export class BrowserTranslatorError extends Error {}

const languageName = (code: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};

async function detect(sample: string): Promise<string | null> {
  if (!g.LanguageDetector || !sample.trim()) return null;
  try {
    detector ??= await g.LanguageDetector.create();
    const [best] = await detector.detect(sample.slice(0, 2000));
    return best && best.confidence > 0.4 && best.detectedLanguage !== 'und' ? base(best.detectedLanguage) : null;
  } catch {
    return null;
  }
}

/** Source language (detected when "auto"), with its translator ready. */
async function prepare(source: string | null | undefined, target: string, sample: string, onStatus?: (s: string) => void) {
  if (!g.Translator) throw new BrowserTranslatorError('This browser has no built-in translator. Update Chrome (version 138 or newer) or choose another translator.');
  let src = base(source);
  if (!src || src === 'auto') src = (await detect(sample)) ?? 'en';
  const tgt = base(target) || 'fi';
  if (src === tgt) return { src, tgt, t: null };
  const key = `${src}>${tgt}`;
  let t = translators.get(key);
  if (!t) {
    const availability = await g.Translator.availability({ sourceLanguage: src, targetLanguage: tgt });
    if (availability === 'unavailable') throw new BrowserTranslatorError(`Chrome cannot translate ${languageName(src)} into ${languageName(tgt)}.`);
    try {
      t = await g.Translator.create({
        sourceLanguage: src,
        targetLanguage: tgt,
        monitor: (m) =>
          m.addEventListener('downloadprogress', (e) => onStatus?.(`Downloading the ${languageName(src)} → ${languageName(tgt)} translator… ${Math.round((e as ProgressEvent).loaded * 100)}%`)),
      });
    } catch (err) {
      if ((err as Error).name === 'NotAllowedError') {
        throw new BrowserTranslatorError('Chrome needs a click to download its translator: click the button again.');
      }
      throw err;
    }
    translators.set(key, t);
  }
  return { src, tgt, t };
}

/** Markers of the app's plain-text articles (headings, list items, quotes) are kept as they are. */
const PREFIX = /^(\s*(?:#{1,6}\s+|[•\-*–]\s+|>\s+|\d{1,3}[.)]\s+)?)([\s\S]*)$/;

async function translateLines(t: TranslatorLike, text: string) {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const [, prefix, body] = line.match(PREFIX) ?? ['', '', line];
    out.push(/\p{L}/u.test(body) ? prefix + (await t.translate(body)) : line);
  }
  return out.join('\n');
}

/**
 * Translates several texts from one source (same language): e.g. [title, content].
 * `sample` is used to detect the language when source is "auto".
 */
export async function translateInBrowser(
  texts: string[],
  opts: { source?: string | null; target: string; sample?: string; onStatus?: (s: string) => void },
) {
  const { t } = await prepare(opts.source, opts.target, opts.sample ?? texts.join('\n'), opts.onStatus);
  if (!t) return texts;
  const out: string[] = [];
  for (const text of texts) out.push(text ? await translateLines(t, text) : text);
  return out;
}
