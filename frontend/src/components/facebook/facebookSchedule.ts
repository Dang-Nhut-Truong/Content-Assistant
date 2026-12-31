import { useQuery } from '@tanstack/react-query';
import { get } from '@/services/api';

export type PostKind = 'photo' | 'video';

export interface FacebookPage {
  id: string;
  name: string;
  assetId: string;
  account: string | null;
}

export interface FacebookScheduleRow {
  id: string;
  postId: string;
  kind: PostKind;
  scheduledAt: string;
  link: string | null;
  createdAt: string;
  page: { id: string; name: string } | null;
}

export interface PlanRow {
  postId: string;
  skip?: string;
  caption?: string;
  comment?: string | null;
  media?: { path: string; mime: string };
  at?: string;
}

export interface Plan {
  page: FacebookPage;
  kind: PostKind;
  rows: PlanRow[];
}

export function useFacebookPages() {
  return useQuery({ queryKey: ['facebook', 'pages'], queryFn: () => get<FacebookPage[]>('/facebook/pages') });
}

export function useFacebookStatus() {
  return useQuery({ queryKey: ['facebook', 'status'], queryFn: () => get<{ photoSlots: string[]; videoSlots: string[]; minLeadMinutes: number; maxLeadDays: number }>('/facebook/status'), staleTime: 60_000 });
}

/** A Date as the value of an <input type="datetime-local"> (local time). */
export function toLocalInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The comment under a live post: the WordPress link, tagged ?utm_source=im (photo) or ?utm_source=re (reel), through Facebook's link page. */
export function commentFor(link: string, kind: PostKind = 'photo'): string {
  const base = link.trim().replace(/([?&])utm_source=[^&#]*&?/g, '$1').replace(/[?&]$/, '');
  return `https://l.facebook.com/l.php?u=${base}${base.includes('?') ? '&' : '?'}utm_source=${kind === 'video' ? 're' : 'im'}`;
}

/** Re-encodes a picture as JPEG (quality 0.92) in the page. */
async function toJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/webp' }));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Could not turn the WebP picture into a JPEG');
  return new Uint8Array(await blob.arrayBuffer());
}

async function mediaFile(path: string, mime: string, index: number) {
  const res = await fetch(`/media/${path.split('/').map(encodeURIComponent).join('/')}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Could not read a file of the app (HTTP ${res.status})`);
  let bytes: Uint8Array = new Uint8Array(await res.arrayBuffer());
  // Business Suite's bulk tool refuses WebP (the AI images): hand it a JPEG
  if (mime === 'image/webp') {
    bytes = await toJpeg(bytes);
    mime = 'image/jpeg';
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const ext = mime.includes('video') ? 'mp4' : (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  return { b64: btoa(bin), name: `post-${index + 1}.${ext}`, mime };
}

type FillPlan = { page: { assetId: string }; kind: PostKind; rows: PlanRow[] };

/** Hands bulk plans (one per Page) to the browser extension, which opens Business Suite and fills each. */
export async function fillBusinessSuite(plans: FillPlan | FillPlan[]) {
  const list = Array.isArray(plans) ? plans : [plans];
  const jobs: { assetId: string; kind: PostKind; rows: unknown[] }[] = [];
  let n = 0;
  for (const plan of list) {
    const ready = plan.rows.filter((r) => !r.skip && r.media && r.caption);
    if (!ready.length) continue;
    const rows: { caption: string; at: string | null; comment: string | null; media: { b64: string; name: string; mime: string } }[] = [];
    for (const r of ready) rows.push({ caption: r.caption!, at: r.at ?? null, comment: r.comment ?? null, media: await mediaFile(r.media!.path, r.media!.mime, n++) });
    jobs.push({ assetId: plan.page.assetId, kind: plan.kind, rows });
  }
  if (!jobs.length) throw new Error('Nothing to fill');
  const requestId = crypto.randomUUID();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('The browser extension did not respond. Install or reload it (version 2.2.3 or newer) in this browser, reload this page and try again.'));
    }, 8000);
    function onMessage(e: MessageEvent) {
      if (e.source !== window || e.data?.source !== 'fca-collector' || e.data.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (e.data.type === 'fill-meta-started') resolve();
      else reject(new Error(e.data.error || 'The extension could not start'));
    }
    window.addEventListener('message', onMessage);
    window.postMessage({ source: 'fca-app', type: 'fill-meta', requestId, jobs }, window.location.origin);
  });
}
