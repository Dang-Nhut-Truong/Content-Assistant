import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, ExternalLink, ImageUp } from 'lucide-react';
import { Button, CopyButton, Modal } from '@/components/ui';
import { errorMessage, get, put } from '@/services/api';
import type { ContentImage } from '@/types';

const GEMINI_URL = 'https://gemini.google.com/app';

/**
 * Remake an image by hand on Gemini (free, on the web): copy the prompt, download the image, make it
 * on Gemini, then paste / drop / choose the new picture here: it replaces the image in the app.
 */
export function RemakeImageModal({ postId, image, fileName, onClose, onDone }: { postId: string; image: ContentImage | null; fileName: string; onClose: () => void; onDone: () => void }) {
  const open = Boolean(image);
  const prompt = useQuery({ queryKey: ['remake-prompt', postId], queryFn: () => get<{ prompt: string; country: string }>(`/posts/${postId}/remake-prompt`), enabled: open });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);

  const take = (f: File | null | undefined) => {
    if (!f || !f.type.startsWith('image/')) return toast.error('That is not a picture');
    setFile(f);
  };

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Ctrl+V anywhere while the window is open: the picture copied from Gemini
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) {
        e.preventDefault();
        take(item.getAsFile());
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [open]);

  useEffect(() => {
    if (!open) setFile(null);
  }, [open]);

  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('image', file!, file!.name || 'gemini.png');
      return put(`/posts/${postId}/images/${image!.id}`, form);
    },
    onSuccess: () => {
      toast.success('Image replaced');
      onDone();
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Remake on Gemini"
      description={prompt.data ? `The prompt changes the people, setting and flag to ${prompt.data.country}.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button icon={<ImageUp className="size-4" />} disabled={!file} loading={save.isPending} onClick={() => save.mutate()}>Replace the image</Button>
        </>
      }
    >
      {image && (
        <ol className="space-y-4 text-sm">
          <li className="space-y-2">
            <p className="font-medium">1. Copy the prompt</p>
            <div className="flex items-start gap-2">
              <p className="max-h-28 min-w-0 flex-1 overflow-auto rounded bg-slate-50 p-2 text-xs text-slate-700">{prompt.data?.prompt ?? 'Loading…'}</p>
              {prompt.data && <CopyButton text={prompt.data.prompt} />}
            </div>
          </li>
          <li className="flex flex-wrap items-center gap-3">
            <p className="font-medium">2. Download the image</p>
            <img src={image.url} alt="" className="size-14 rounded object-cover" />
            <a href={image.url} download={fileName}><Button size="sm" variant="secondary" icon={<Download className="size-3.5" />}>Download</Button></a>
          </li>
          <li className="flex flex-wrap items-center gap-3">
            <p className="font-medium">3. On Gemini: add the image, paste the prompt, send</p>
            <a href={GEMINI_URL} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="secondary" icon={<ExternalLink className="size-3.5" />}>Open Gemini</Button></a>
          </li>
          <li className="space-y-2">
            <p className="font-medium">4. Copy the new picture on Gemini, then paste it here (Ctrl+V), drop it, or choose the file</p>
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); take(e.dataTransfer.files[0]); }}
              onClick={() => pickRef.current?.click()}
              className={`flex min-h-40 cursor-pointer items-center justify-center rounded-lg border-2 border-dashed p-3 text-center ${dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-slate-50'}`}
            >
              {preview ? (
                <img src={preview} alt="New" className="max-h-64 rounded object-contain" />
              ) : (
                <span className="text-slate-500">Ctrl+V the picture, drop it here, or click to choose a file</span>
              )}
            </div>
            <input ref={pickRef} type="file" accept="image/*" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
          </li>
        </ol>
      )}
    </Modal>
  );
}
