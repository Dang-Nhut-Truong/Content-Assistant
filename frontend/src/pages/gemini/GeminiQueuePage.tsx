import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ClipboardCopy, ExternalLink, ImageUp, Layers, Send, SkipForward, Sparkles } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, PageHeader } from '@/components/ui';
import { errorMessage, get, post, put } from '@/services/api';
import { sendAllToFlow, sendToGemini, type GeminiQueueItem as QueueItem, type ImageTool } from '@/lib/geminiRelay';

const GEMINI_URL = 'https://gemini.google.com/app';

/** The image as PNG (what the clipboard takes), drawn from the app's copy. */
async function imageAsPng(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`Could not read the image (HTTP ${res.status})`);
  const blob = await res.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not convert the image'))), 'image/png'));
}

/**
 * Gemini queue: the collected images to remake on Gemini, one at a time.
 * "Send to Gemini" fills Gemini through the extension; its panel's "Save & next" is handled by
 * GeminiRelay (on every page). By hand: copy image + prompt, paste Gemini's picture back here.
 */
export function GeminiQueuePage() {
  const qc = useQueryClient();
  const queue = useQuery({ queryKey: ['gemini-queue'], queryFn: () => get<QueueItem[]>('/gemini-queue') });
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const items = (queue.data ?? []).filter((i) => !skipped.has(i.id));
  const item = items[0];
  const [copied, setCopied] = useState<{ image?: boolean; prompt?: boolean }>({});
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState<ImageTool | 'batch' | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);

  useEffect(() => setCopied({}), [item?.id]);

  const start = async (tool: ImageTool) => {
    if (!item) return;
    setSending(tool);
    try {
      await sendToGemini(item, items.length, tool);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(null);
    }
  };

  const sendAll = async () => {
    if (!items.length) return;
    setSending('batch');
    try {
      const n = await sendAllToFlow(items);
      toast.success(`Uploading ${n} image(s) to Flow: follow the panel there`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(null);
    }
  };

  const replace = useMutation({
    mutationFn: ({ target, file }: { target: QueueItem; file: File }) => {
      const form = new FormData();
      form.append('image', file, file.name || 'gemini.png');
      return put(`/posts/${target.postId}/images/${target.id}`, form);
    },
    onSuccess: (_d, { target }) => {
      toast.success('Image replaced: next one');
      setSkipped((s) => new Set(s).add(target.id));
      void qc.invalidateQueries({ queryKey: ['gemini-queue'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const skip = useMutation({
    mutationFn: (target: QueueItem) => post(`/gemini-queue/${target.id}/skip`),
    onSuccess: (_d, target) => {
      setSkipped((s) => new Set(s).add(target.id));
      void qc.invalidateQueries({ queryKey: ['gemini-queue'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const take = useCallback(
    (file: File | null | undefined) => {
      if (!item || replace.isPending) return;
      if (!file || !file.type.startsWith('image/')) return void toast.error('That is not a picture');
      replace.mutate({ target: item, file });
    },
    [item, replace],
  );

  // Ctrl+V on this page: Gemini's picture for the current image
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
      if (file) {
        e.preventDefault();
        take(file);
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [take]);

  const copyImage = async () => {
    try {
      const png = await imageAsPng(item!.url);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      setCopied((c) => ({ ...c, image: true }));
      toast.success('Image copied: Ctrl+V it on Gemini');
    } catch (err) {
      toast.error(`Could not copy the image: ${errorMessage(err)}`);
    }
  };
  const copyPrompt = async () => {
    await navigator.clipboard.writeText(item!.prompt);
    setCopied((c) => ({ ...c, prompt: true }));
    toast.success('Prompt copied: Ctrl+V it on Gemini, then send');
  };

  return (
    <>
      <PageHeader
        title="Image queue"
        description="Collected images to remake on Google Flow or Gemini, one at a time. The new picture replaces the image in the app."
        actions={<a href={GEMINI_URL} target="_blank" rel="noopener noreferrer"><Button variant="secondary" icon={<ExternalLink className="size-4" />}>Open Gemini</Button></a>}
      />
      {queue.isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : !item ? (
        <Card>
          <CardBody className="text-sm text-slate-600">
            Nothing waiting. Tick <b>“Queue the images for Gemini”</b> when you collect, and the images come here.
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader
              title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-brand-600" /> {items.length} image(s) waiting</span>}
              description={<Link to={`/posts/${item.postId}`} className="hover:underline">{item.caption || 'Open the post'}</Link>}
            />
            <CardBody className="space-y-4 text-sm">
              <img src={item.url} alt="" className="max-h-80 w-full rounded-lg bg-slate-100 object-contain" />
              <div className="rounded-lg border border-brand-200 bg-brand-50 p-3">
                <div className="flex flex-wrap gap-2">
                  <Button icon={<Send className="size-4" />} loading={sending === 'flow'} disabled={!!sending} onClick={() => void start('flow')}>
                    Send to Flow
                  </Button>
                  <Button icon={<Layers className="size-4" />} loading={sending === 'batch'} disabled={!!sending} onClick={() => void sendAll()} title="Upload every image of the queue into the Flow project; you make the pictures, then Save all on Flow's panel">
                    Send all {items.length} to Flow
                  </Button>
                  <Button variant="secondary" icon={<Sparkles className="size-4" />} loading={sending === 'gemini'} disabled={!!sending} onClick={() => void start('gemini')}>
                    Send to Gemini
                  </Button>
                </div>
                <p className="mt-2 text-xs text-slate-600">
                  The extension puts this image and the prompt into your Google Flow project (image mode, x1) or a new Gemini chat. You press
                  the arrow ➜ there, then <b>Save &amp; next ➜</b> on its panel when the picture is made: it replaces the image here at once and
                  the next image goes in. <b>Send all</b> uploads every image at once: add each to the prompt yourself, make them all, then press
                  <b> Save all</b> on the panel; it pairs each new picture with its image for you to check before saving. Keep the app open in a tab (any page).
                </p>
              </div>
              <p className="text-xs font-medium text-slate-500">Or by hand:</p>
              <ol className="space-y-3">
                <li className="flex flex-wrap items-center gap-2">
                  <span className="w-6 font-semibold">1.</span>
                  <Button icon={<ClipboardCopy className="size-4" />} variant={copied.image ? 'secondary' : 'primary'} onClick={() => void copyImage()}>
                    {copied.image ? 'Image copied ✓' : 'Copy image'}
                  </Button>
                  <span className="text-slate-500">→ Ctrl+V on Gemini</span>
                </li>
                <li className="flex flex-wrap items-center gap-2">
                  <span className="w-6 font-semibold">2.</span>
                  <Button icon={<ClipboardCopy className="size-4" />} variant={copied.prompt ? 'secondary' : 'primary'} onClick={() => void copyPrompt()}>
                    {copied.prompt ? 'Prompt copied ✓' : 'Copy prompt'}
                  </Button>
                  <span className="text-slate-500">→ Ctrl+V on Gemini, then send ({item.country})</span>
                </li>
                <li className="flex flex-wrap items-center gap-2">
                  <span className="w-6 font-semibold">3.</span>
                  <span>On Gemini: right-click the new picture → <b>Copy image</b>, come back, <b>Ctrl+V</b> here.</span>
                </li>
              </ol>
              <details className="text-xs text-slate-500">
                <summary className="cursor-pointer">Show the prompt</summary>
                <p className="mt-1 rounded bg-slate-50 p-2">{item.prompt}</p>
              </details>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Gemini's picture" description="Ctrl+V anywhere on this page, drop the file, or click to choose it. It is saved at once." />
            <CardBody className="space-y-3">
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); take(e.dataTransfer.files[0]); }}
                onClick={() => pickRef.current?.click()}
                className={`flex min-h-80 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center text-sm ${dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-slate-50'}`}
              >
                <ImageUp className="size-8 text-slate-400" />
                {replace.isPending ? <span className="text-brand-700">Saving…</span> : <span className="text-slate-500">Ctrl+V the picture from Gemini</span>}
              </div>
              <input ref={pickRef} type="file" accept="image/*" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
              <div className="flex justify-end">
                <Button variant="secondary" icon={<SkipForward className="size-4" />} loading={skip.isPending} onClick={() => skip.mutate(item)}>
                  Skip (keep this image)
                </Button>
              </div>
              {items.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pt-2">
                  {items.slice(1, 12).map((i) => <img key={i.id} src={i.url} alt="" className="size-14 shrink-0 rounded object-cover opacity-70" />)}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
