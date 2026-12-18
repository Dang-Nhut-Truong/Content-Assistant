import { useEffect, useState } from 'react';

/**
 * Translation runs as one request, so there is no real percentage to report. The bar follows an
 * estimate (from how long this engine took before, per character) and eases toward 95% until the
 * request ends; it never claims "done" before the result is back.
 */
const STORE_KEY = 'fca.translateSpeed';
/** Default milliseconds per 1,000 characters when an engine has not been measured yet. */
const DEFAULT_MS_PER_K: Record<string, number> = { deepl: 800, gemini: 4000, groq: 3000, openrouter: 12000, mistral: 4000, custom: 5000 };
const BASE_MS = 3000;

type Speeds = Record<string, number>;
const readSpeeds = (): Speeds => {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Speeds;
  } catch {
    return {};
  }
};

export function estimateMs(engine: string, chars: number) {
  const perK = readSpeeds()[engine] ?? DEFAULT_MS_PER_K[engine] ?? 5000;
  return BASE_MS + (Math.max(chars, 200) / 1000) * perK;
}

/** Remembers how fast an engine was, so the next estimate is closer (moving average). */
export function recordSpeed(engine: string, chars: number, durationMs: number | null | undefined) {
  if (!durationMs || chars < 100) return;
  const perK = Math.max(0, durationMs - BASE_MS) / (chars / 1000);
  const speeds = readSpeeds();
  speeds[engine] = speeds[engine] ? speeds[engine] * 0.6 + perK * 0.4 : perK;
  localStorage.setItem(STORE_KEY, JSON.stringify(speeds));
}

export function TranslationProgress({ engine, chars, label }: { engine: string; chars: number; label: string }) {
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const estimate = estimateMs(engine, chars);
  const elapsed = now - started;
  // Linear up to 85% at the estimate, then slows down and stays below 95% until the result arrives
  const pct =
    elapsed <= estimate ? (elapsed / estimate) * 85 : 85 + 10 * (1 - Math.exp(-(elapsed - estimate) / estimate));
  const left = Math.ceil((estimate - elapsed) / 1000);
  const seconds = Math.floor(elapsed / 1000);

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="tabular-nums text-slate-500">{Math.round(pct)}%</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-gradient-to-r from-brand-500 to-emerald-500 transition-[width] duration-300 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="text-xs tabular-nums text-slate-500">
        {seconds}s elapsed · {left > 0 ? `about ${left}s left` : 'almost done, waiting for the translator…'}
      </div>
    </div>
  );
}
