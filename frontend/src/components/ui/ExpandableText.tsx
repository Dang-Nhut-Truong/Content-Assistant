import { useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';

/** Long text shown collapsed to a few lines, with "Xem thêm…" / "Thu gọn" when it does not fit. */
export function ExpandableText({ text, lines = 5, className }: { text: string; lines?: number; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open, lines]);

  return (
    <div className={className}>
      <p
        ref={ref}
        className="whitespace-pre-wrap"
        style={open ? undefined : { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden' }}
      >
        {text}
      </p>
      {(overflows || open) && (
        <button type="button" className={clsx('mt-1 text-sm font-medium text-brand-600 hover:underline')} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Thu gọn' : 'Xem thêm…'}
        </button>
      )}
    </div>
  );
}
