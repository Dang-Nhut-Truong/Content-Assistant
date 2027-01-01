import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorMessage, get, post, put } from '@/services/api';

/** One image of the Gemini queue, as GET /gemini-queue gives it. */
export interface GeminiQueueItem {
  id: string;
  postId: string;
  url: string;
  mimeType: string;
  caption: string;
  language: string;
  country: string;
  prompt: string;
}

const EXT_MIN = [2, 9, 0];

/** Where the queued images are remade: Google Flow (image mode) or the Gemini web app. */
export type ImageTool = 'flow' | 'gemini';

export function geminiExtensionOk(): boolean {
  const v = document.documentElement.dataset.fcaCollector;
  if (!v) return false;
  const p = v.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((p[i] ?? 0) !== EXT_MIN[i]) return (p[i] ?? 0) > EXT_MIN[i];
  return true;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

type Reply = { error?: string; image?: string; text?: string };

/** Talks to the extension: fill Gemini with an image + prompt, or show a message on its panel. */
export function extFillGemini(payload: { item?: unknown; status?: unknown; batch?: unknown[]; tool?: ImageTool }): Promise<Reply> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      resolve({ error: 'The extension did not answer: is it installed and up to date?' });
    }, 60000);
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.data?.source !== 'fca-collector' || e.data.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve(e.data as Reply);
    };
    window.addEventListener('message', onMsg);
    window.postMessage({ source: 'fca-app', type: 'fill-gemini', requestId, ...payload }, window.location.origin);
  });
}

/** Puts this image and its prompt into Flow (image mode) or a fresh Gemini chat: you press send there. */
export async function sendToGemini(target: GeminiQueueItem, left: number, tool: ImageTool = 'flow'): Promise<void> {
  if (!geminiExtensionOk()) throw new Error('Install or update the FCA extension (version 2.9.0 or newer), then reload this page');
  const res = await fetch(target.url, { credentials: 'include' });
  if (!res.ok) throw new Error(`Could not read the image (HTTP ${res.status})`);
  const blob = await res.blob();
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const reply = await extFillGemini({
    tool,
    item: { itemId: target.id, dataUrl: await blobToDataUrl(blob), name: `image.${ext}`, prompt: target.prompt, left, country: target.country },
  });
  if (reply.error) throw new Error(reply.error);
  if (reply.image && reply.image !== 'ok') toast.warning('The image was not attached: use “Copy image” on the panel');
}

/**
 * Batch: uploads every queued image into the Flow project at once. You add each to the prompt and
 * make the pictures; "Save all" on Flow's panel matches the pictures to their images and saves them.
 */
export async function sendAllToFlow(items: GeminiQueueItem[]): Promise<number> {
  if (!geminiExtensionOk()) throw new Error('Install or update the FCA extension (version 2.9.0 or newer), then reload this page');
  const batch = [];
  for (const [i, it] of items.entries()) {
    const res = await fetch(it.url, { credentials: 'include' });
    if (!res.ok) continue;
    const blob = await res.blob();
    const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    batch.push({ itemId: it.id, dataUrl: await blobToDataUrl(blob), name: `fca-${i + 1}-${it.id.slice(-6)}.${ext}`, prompt: it.prompt, country: it.country });
  }
  if (!batch.length) throw new Error('No image could be read');
  const reply = await extFillGemini({ tool: 'flow', batch });
  if (reply.error) throw new Error(reply.error);
  return batch.length;
}

// Images being saved right now: not sent to Gemini again meanwhile
const saving = new Set<string>();

/**
 * Mounted on every page of the app: handles the Gemini panel's buttons even when you are not on the
 * Gemini queue page. "Save & next" saves Gemini's picture at once and sends the next image.
 */
export function GeminiRelay() {
  const qc = useQueryClient();

  useEffect(() => {
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ['gemini-queue'] });
      void qc.invalidateQueries({ queryKey: ['posts'] });
    };

    const goOn = async (doneId: string, tool: ImageTool) => {
      const queue = await get<GeminiQueueItem[]>('/gemini-queue');
      const rest = queue.filter((i) => i.id !== doneId && !saving.has(i.id));
      if (rest[0]) await sendToGemini(rest[0], rest.length, tool);
      else await extFillGemini({ tool, status: { text: '<b>Queue finished.</b> All images are done.', done: true } });
    };

    const saveResult = async (itemId: string, dataUrl: string) => {
      const queue = qc.getQueryData<GeminiQueueItem[]>(['gemini-queue']) ?? (await get<GeminiQueueItem[]>('/gemini-queue'));
      const target = queue.find((i) => i.id === itemId) ?? (await get<GeminiQueueItem[]>('/gemini-queue')).find((i) => i.id === itemId);
      if (!target) throw new Error('That image is no longer in the queue');
      saving.add(itemId);
      try {
        const blob = await (await fetch(dataUrl)).blob();
        const form = new FormData();
        form.append('image', new File([blob], 'gemini.png', { type: blob.type || 'image/png' }), 'gemini.png');
        await put(`/posts/${target.postId}/images/${target.id}`, form);
      } finally {
        saving.delete(itemId);
      }
    };

    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.data?.source !== 'fca-collector') return;
      const { type, itemId, dataUrl } = e.data as { type: string; itemId?: string; dataUrl?: string };
      const tool: ImageTool = e.data.tool === 'gemini' ? 'gemini' : 'flow';
      // Batch "Save all" on Flow: every ticked picture, one after the other
      if (type === 'gemini-batch-save' && Array.isArray(e.data.results)) {
        const results = e.data.results as { itemId: string; dataUrl: string }[];
        void (async () => {
          let ok = 0;
          const failed: string[] = [];
          for (const r of results) {
            try {
              await saveResult(r.itemId, r.dataUrl);
              ok++;
            } catch (err) {
              failed.push(errorMessage(err));
            }
          }
          refresh();
          if (ok) toast.success(`${ok} Flow picture(s) saved`);
          if (failed.length) toast.error(`${failed.length} NOT saved (${[...new Set(failed)][0]}): they stay in the queue`);
          void extFillGemini({ tool: 'flow', status: { text: failed.length ? `Saved ${ok}; ${failed.length} NOT saved: ${[...new Set(failed)][0]}` : `<b>${ok} picture(s) saved in the app.</b>`, error: failed.length > 0 } });
        })();
        return;
      }
      if (typeof itemId !== 'string') return;

      if ((type === 'gemini-next' || type === 'gemini-result') && typeof dataUrl === 'string') {
        // Save, and meanwhile send the next image so you don't wait
        const save = saveResult(itemId, dataUrl).then(
          () => {
            toast.success(tool === 'flow' ? 'Flow picture saved' : 'Gemini picture saved');
            refresh();
          },
          (err) => {
            const msg = `The last picture was NOT saved (${errorMessage(err)}). It stays in the queue.`;
            toast.error(msg);
            void extFillGemini({ tool, status: { text: msg, error: true } });
          },
        );
        void goOn(itemId, tool).catch((err) => toast.error(errorMessage(err)));
        void save;
      }

      if (type === 'gemini-skip') {
        void post(`/gemini-queue/${itemId}/skip`)
          .then(() => {
            refresh();
            return goOn(itemId, tool);
          })
          .catch((err) => toast.error(errorMessage(err)));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [qc]);

  return null;
}
