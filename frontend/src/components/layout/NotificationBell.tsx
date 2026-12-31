import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { AlertTriangle, Bell, CheckCircle2, Info, XCircle } from 'lucide-react';
import { get } from '@/services/api';

/** A notice pushed by the server (socket.io), see backend/src/lib/realtime.ts */
interface Notice {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
  link?: string;
  silent?: boolean;
  at: string;
}

type RefreshKey = 'posts' | 'collect-jobs' | 'flow' | 'wordpress' | 'facebook' | 'gemini-queue';

/** Query keys to refetch for each kind of change. */
const QUERY_KEYS: Record<RefreshKey, unknown[][]> = {
  posts: [['posts'], ['post'], ['dashboard'], ['video-queue'], ['gemini-queue']],
  'collect-jobs': [['collect-jobs']],
  flow: [['videos', 'auto', 'status']],
  wordpress: [['wordpress']],
  facebook: [['facebook']],
  'gemini-queue': [['gemini-queue']],
};

const SEEN_KEY = 'fca.notices.seenAt';

const ICONS = {
  info: <Info className="size-4 text-blue-500" />,
  success: <CheckCircle2 className="size-4 text-emerald-500" />,
  warning: <AlertTriangle className="size-4 text-amber-500" />,
  error: <XCircle className="size-4 text-red-500" />,
};

function ago(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Real-time notices: connects to the server once logged in, shows toasts (warnings stay longer),
 * refreshes the lists that changed, and keeps the latest notices in the bell.
 */
export function NotificationBell() {
  const qc = useQueryClient();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState(() => localStorage.getItem(SEEN_KEY) ?? '');
  const [connected, setConnected] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    get<Notice[]>('/notices').then(setNotices).catch(() => undefined);
    const socket: Socket = io({ path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('notice', (n: Notice) => {
      setNotices((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, 50));
      if (n.silent) return;
      const show = { success: toast.success, info: toast.info, warning: toast.warning, error: toast.error }[n.level];
      show(n.title, { description: n.message, duration: n.level === 'warning' || n.level === 'error' ? 15000 : 5000 });
    });
    socket.on('refresh', (keys: RefreshKey[]) => {
      for (const k of keys) for (const queryKey of QUERY_KEYS[k] ?? []) void qc.invalidateQueries({ queryKey });
    });
    return () => {
      socket.disconnect();
    };
  }, [qc]);

  // Close when clicking elsewhere
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const unread = notices.filter((n) => n.at > seenAt).length;
  const toggle = () => {
    setOpen((o) => !o);
    if (!open && notices[0]) {
      setSeenAt(notices[0].at);
      localStorage.setItem(SEEN_KEY, notices[0].at);
    }
  };

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={toggle}
        className="relative rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        aria-label={`Notifications${unread ? ` (${unread} new)` : ''}`}
        title={connected ? 'Notifications (live)' : 'Notifications (reconnecting…)'}
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-4 text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
        <span className={`absolute bottom-1 right-1 size-1.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-slate-300'}`} />
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-96 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-700">Notifications</div>
          <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
            {notices.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">Nothing yet</li>}
            {notices.map((n) => {
              const body = (
                <div className="flex gap-3 px-4 py-2.5 text-sm hover:bg-slate-50">
                  <span className="mt-0.5 shrink-0">{ICONS[n.level]}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-800">{n.title}</p>
                    {n.message && <p className="line-clamp-3 text-xs text-slate-500">{n.message}</p>}
                    <p className="mt-0.5 text-[11px] text-slate-400">{ago(n.at)}</p>
                  </div>
                </div>
              );
              return (
                <li key={n.id}>
                  {n.link ? <Link to={n.link} onClick={() => setOpen(false)}>{body}</Link> : body}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
