import { useEffect, useState } from 'react';
import { estimateMs } from './TranslationProgress';

/**
 * Small circular progress for a caption being translated in the background. Like the progress bar,
 * the percentage is an estimate (time since the translation started vs. the usual duration) that
 * stops short of 100% until the result is saved.
 */
export function TranslationRing({ since, chars, engine, size = 36 }: { since: string; chars: number; engine?: string; size?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const est = estimateMs(engine ?? localStorage.getItem('fca.captionEngine') ?? 'ai', chars);
  const elapsed = Math.max(0, now - new Date(since).getTime());
  const pct = elapsed <= est ? (elapsed / est) * 85 : 85 + 10 * (1 - Math.exp(-(elapsed - est) / est));
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label="Translating caption"
      title={`Translating… about ${Math.round(pct)}% (${Math.floor(elapsed / 1000)}s)`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="fca-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#fca-ring)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: 'stroke-dashoffset 0.5s linear' }}
        />
      </svg>
      <span className="absolute text-[10px] font-semibold tabular-nums text-slate-600">{Math.round(pct)}%</span>
    </div>
  );
}
