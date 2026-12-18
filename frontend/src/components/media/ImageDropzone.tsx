import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { ImagePlus, X } from 'lucide-react';
import { formatBytes } from '@/lib/format';

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

/**
 * Pick, drag & drop or paste (Ctrl+V) images. Shows previews before upload.
 * Validation here is only for UX - the server checks the real file content.
 */
export function ImageDropzone({ files, onChange, maxSizeMb = 15 }: { files: File[]; onChange: (files: File[]) => void; maxSizeMb?: number }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const add = useCallback(
    (incoming: File[]) => {
      const ok: File[] = [];
      const bad: string[] = [];
      for (const f of incoming) {
        if (!ACCEPT.includes(f.type)) bad.push(`${f.name}: not a supported image`);
        else if (f.size > maxSizeMb * 1024 * 1024) bad.push(`${f.name}: larger than ${maxSizeMb} MB`);
        else ok.push(f);
      }
      setRejected(bad);
      if (ok.length) onChange([...files, ...ok]);
    },
    [files, onChange, maxSizeMb],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (pasted.length) {
        e.preventDefault();
        add(pasted.map((f, i) => (f.name === 'image.png' ? new File([f], `pasted-${Date.now()}-${i}.png`, { type: f.type }) : f)));
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [add]);

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          add([...e.dataTransfer.files]);
        }}
        onClick={() => inputRef.current?.click()}
        className={clsx(
          'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition',
          dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 hover:border-brand-400 hover:bg-slate-50',
        )}
      >
        <ImagePlus className="mb-2 size-8 text-slate-400" />
        <p className="text-sm font-medium text-slate-700">Drop images here, click to browse, or paste with Ctrl+V</p>
        <p className="mt-1 text-xs text-slate-500">JPG, PNG, WEBP, GIF, AVIF · max {maxSizeMb} MB each</p>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT.join(',')}
          multiple
          hidden
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {rejected.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-red-600">
          {rejected.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
              <img src={previews[i]} alt={f.name} className="aspect-square w-full object-cover" />
              <div className="truncate bg-white px-2 py-1 text-[11px] text-slate-500">{formatBytes(f.size)}</div>
              <button
                type="button"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-1 text-white opacity-0 transition group-hover:opacity-100"
                aria-label="Remove image"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
