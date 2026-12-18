import { NavLink } from 'react-router';
import clsx from 'clsx';
import {
  Clapperboard,
  FileText,
  History,
  Languages,
  LayoutDashboard,
  Newspaper,
  PackageCheck,
  Rss,
  Settings,
  X,
} from 'lucide-react';

export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/sources', label: 'Sources', icon: Rss },
  { to: '/posts', label: 'Collected Posts', icon: Newspaper },
  { to: '/translations', label: 'Translation Manager', icon: Languages },
  { to: '/videos', label: 'Video Generator', icon: Clapperboard },
  { to: '/articles', label: 'Article Manager', icon: FileText },
  { to: '/packages', label: 'Content Packages', icon: PackageCheck },
  { to: '/history', label: 'Workflow History', icon: History },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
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
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                  isActive ? 'bg-brand-600 text-white shadow-sm' : 'hover:bg-sidebar-hover hover:text-white',
                )
              }
            >
              <Icon className="size-[18px] shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/5 px-5 py-4 text-[11px] leading-relaxed text-slate-500">
          Prepares content for <span className="text-slate-300">manual</span> publishing on Facebook &amp; WordPress.
        </div>
      </aside>
    </>
  );
}
