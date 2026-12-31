import { NavLink, useLocation } from 'react-router';
import clsx from 'clsx';
import { Bot, CalendarClock, Globe, Newspaper, PlusCircle, Rss, Settings, Sparkles, X } from 'lucide-react';

export const NAV = [
  { to: '/posts/new', label: 'Collect', icon: PlusCircle },
  { to: '/sources', label: 'Sources', icon: Rss },
  { to: '/posts', label: 'Collected Posts', icon: Newspaper },
  { to: '/wordpress', label: 'WordPress', icon: Globe },
  { to: '/facebook', label: 'Facebook', icon: CalendarClock },
  { to: '/gemini', label: 'Gemini queue', icon: Sparkles },
  { to: '/assistant', label: 'Assistant', icon: Bot },
  { to: '/settings', label: 'Settings', icon: Settings },
];

/** Collected Posts covers the post pages, but not the Collect page that lives under /posts/new. */
const isActivePath = (to: string, path: string) =>
  to === '/posts' ? path === '/posts' || (path.startsWith('/posts/') && !path.startsWith('/posts/new')) : path === to || path.startsWith(to + '/');

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pathname } = useLocation();
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden" onClick={onClose} />}
      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-sidebar text-slate-300 transition-transform lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">FI</div>
            <div className="leading-tight">
              <div className="text-sm font-semibold text-white">Finnish Content</div>
              <div className="text-[11px] text-slate-400">Assistant</div>
            </div>
          </div>
          <button className="rounded p-1 text-slate-400 hover:text-white lg:hidden" onClick={onClose} aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={() =>
                clsx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                  isActivePath(to, pathname) ? 'bg-brand-600 text-white shadow-sm' : 'hover:bg-sidebar-hover hover:text-white',
                )
              }
            >
              <Icon className="size-[18px] shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/5 px-5 py-4 text-[11px] leading-relaxed text-slate-500">
          Collects Facebook posts, then translates their news articles and publishes them on WordPress.
        </div>
      </aside>
    </>
  );
}
