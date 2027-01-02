import { useState } from 'react';
import { setVideoParallel, videoParallel } from '@/lib/flowVideo';

/** How many videos Google Flow makes at once: each runs in its own Flow window. */
export function VideoParallelSelect() {
  const [n, setN] = useState(videoParallel);
  return (
    <label className="flex items-center gap-1.5 text-xs text-slate-500" title="Each video at once gets its own Flow window (keep them open and visible). Credits per video stay the same; Flow may refuse too many at once.">
      Videos at once
      <select
        className="field w-auto py-1 text-xs"
        value={n}
        onChange={(e) => { const v = Number(e.target.value); setN(v); setVideoParallel(v); }}
        aria-label="Videos at once"
      >
        <option value={1}>1</option>
        <option value={2}>2 (faster)</option>
        <option value={3}>3 (try first)</option>
      </select>
    </label>
  );
}
