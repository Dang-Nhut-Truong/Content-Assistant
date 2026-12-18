import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';

/** Debounced search field. */
export function SearchInput({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  useEffect(() => {
    const t = setTimeout(() => local !== value && onChange(local), 300);
    return () => clearTimeout(t);
  }, [local, value, onChange]);
  return (
    <div className="relative w-full sm:w-72">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
      <input className="field pl-9 pr-8" value={local} placeholder={placeholder} onChange={(e) => setLocal(e.target.value)} />
      {local && (
        <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600" onClick={() => setLocal('')} aria-label="Clear">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
