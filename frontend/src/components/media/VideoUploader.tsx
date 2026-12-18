import { useRef, useState } from 'react';
import clsx from 'clsx';
import { Film, UploadCloud } from 'lucide-react';
import { formatBytes } from '@/lib/format';

export interface VideoMeta {
  durationSec?: number;
  width?: number;
  height?: number;
}

/** Reads duration and dimensions locally before uploading. */
function readMeta(file: File): Promise<VideoMeta> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      resolve({ durationSec: Number.isFinite(video.duration) ? video.duration : undefined, width: video.videoWidth || undefined, height: video.videoHeight || undefined });
      URL.revokeObjectURL(url);
    };
    video.onerror = () => {
      resolve({});
      URL.revokeObjectURL(url);
    };
    video.src = url;
  });
}

export function VideoUploader({
  onUpload,
  maxSizeMb,
  progress,
  busy,
}: {
  onUpload: (file: File, meta: VideoMeta) => void;
  maxSizeMb: number;
  progress: number | null;
  busy?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<File | null>(null);

  const handle = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(file.type)) return setError('Please choose an MP4, MOV or WEBM video');
    if (file.size > maxSizeMb * 1024 * 1024) return setError(`The video is larger than ${maxSizeMb} MB`);
    setCurrent(file);
    onUpload(file, await readMeta(file));
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!busy) handle(e.dataTransfer.files[0]);
      }}
      onClick={() => !busy && inputRef.current?.click()}
      className={clsx(
        'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition',
        dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 hover:border-brand-400 hover:bg-slate-50',
        busy && 'cursor-wait opacity-80',
      )}
    >
      {busy && progress !== null ? (
        <div className="w-full max-w-xs">
          <Film className="mx-auto mb-2 size-7 text-brand-600" />
          <p className="mb-2 truncate text-sm text-slate-700">{current?.name}</p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {progress}% of {formatBytes(current?.size)}
          </p>
        </div>
      ) : (
        <>
          <UploadCloud className="mb-2 size-8 text-slate-400" />
          <p className="text-sm font-medium text-slate-700">Drop the video downloaded from Google Flow, or click to browse</p>
          <p className="mt-1 text-xs text-slate-500">MP4, MOV, WEBM · max {maxSizeMb} MB</p>
        </>
      )}
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        hidden
        onChange={(e) => {
          handle(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
