import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button, type ButtonProps } from './Button';

/** Copies text (or rich HTML with a plain-text fallback) to the clipboard. */
export async function copyToClipboard(text: string, html?: string) {
  if (html && 'ClipboardItem' in window) {
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) }),
    ]);
  } else {
    await navigator.clipboard.writeText(text);
  }
}

export function CopyButton({
  text,
  html,
  label = 'Copy',
  successMessage = 'Copied to clipboard',
  ...rest
}: { text: string; html?: string; label?: string; successMessage?: string } & Omit<ButtonProps, 'onClick'>) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={!text}
      icon={done ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      onClick={async () => {
        try {
          await copyToClipboard(text, html);
          setDone(true);
          toast.success(successMessage);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error('Clipboard is not available in this browser');
        }
      }}
      {...rest}
    >
      {label}
    </Button>
  );
}
