import { useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { LogOut, Menu } from 'lucide-react';
import { NotificationBell } from '@/components/layout/NotificationBell';
import { Sidebar } from '@/components/layout/Sidebar';
import { Spinner } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { GeminiRelay } from '@/lib/geminiRelay';

export function AppLayout() {
  const { user, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  if (loading) return <Spinner label="Loading session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  return (
    <div className="min-h-full">
      <GeminiRelay />
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <div className="flex-1" />
          <NotificationBell />
          <div className="flex items-center gap-1 border-l border-slate-200 pl-3">
            <span className="text-sm font-medium text-slate-700" title={user.workspaceName ? `${user.name} · ${user.workspaceName}` : user.name}>
              {user.email}
            </span>
            <button
              type="button"
              onClick={logout}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
