import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { ContentImage } from '@/types';

export function ImageGallery({
  images,
  selectedId,
  onSelect,
  renderActions,
  columns = 'grid-cols-3 sm:grid-cols-4',
}: {
  images: ContentImage[];
  selectedId?: string | null;
  onSelect?: (img: ContentImage) => void;
  renderActions?: (img: ContentImage) => ReactNode;
  columns?: string;
}) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  return (
    <>
      <div className={clsx('grid gap-3', columns)}>
        {images.map((img, i) => (
          <div
            key={img.id}
            className={clsx(
              'group relative overflow-hidden rounded-lg border bg-slate-100 transition',
              selectedId === img.id ? 'border-brand-500 ring-2 ring-brand-500/40' : 'border-slate-200',
            )}
          >
            <button type="button" className="block w-full" onClick={() => (onSelect ? onSelect(img) : setLightbox(i))}>
              <img src={img.url} alt={img.originalName} loading="lazy" className="aspect-square w-full object-cover" />
            </button>
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-end gap-1 bg-gradient-to-t from-slate-900/70 to-transparent p-1.5 opacity-0 transition group-hover:opacity-100">
              {onSelect && (
                <button type="button" onClick={() => setLightbox(i)} className="rounded bg-white/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                  View
                </button>
              )}
              {renderActions?.(img)}
            </div>
          </div>
        ))}
      </div>
      {lightbox !== null && images[lightbox] && (
        <Lightbox images={images} index={lightbox} onIndex={setLightbox} onClose={() => setLightbox(null)} />
      )}
    </>
  );
}

function Lightbox({ images, index, onIndex, onClose }: { images: ContentImage[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const img = images[index];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6" onClick={onClose}>
      <div className="absolute right-4 top-4 flex gap-2" onClick={(e) => e.stopPropagation()}>
        <a href={img.url} download={img.originalName} className="rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Download">
          <Download className="size-5" />
        </a>
        <button onClick={onClose} className="rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
          <X className="size-5" />
        </button>
      </div>
      {images.length > 1 && (
        <>
          <button className="absolute left-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" onClick={(e) => { e.stopPropagation(); onIndex((index - 1 + images.length) % images.length); }} aria-label="Previous">
            <ChevronLeft className="size-6" />
          </button>
          <button className="absolute right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" onClick={(e) => { e.stopPropagation(); onIndex((index + 1) % images.length); }} aria-label="Next">
            <ChevronRight className="size-6" />
          </button>
        </>
      )}
      <img src={img.url} alt={img.originalName} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
      <div className="absolute bottom-4 text-sm text-white/70">
        {index + 1} / {images.length} · {img.originalName}
      </div>
    </div>,
    document.body,
  );
}
