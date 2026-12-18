import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { LogOut, Menu, Plus } from 'lucide-react';
import { Sidebar } from '@/components/layout/Sidebar';
import { Button, Spinner } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';

export function AppLayout() {
  const { user, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();

  if (loading) return <Spinner label="Loading session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  return (
    <div className="min-h-full">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <div className="flex-1" />
          <Link to="/posts/new">
            <Button size="sm" icon={<Plus className="size-4" />}>
              Collect post
            </Button>
          </Link>
          <div className="hidden items-center gap-2 border-l border-slate-200 pl-3 sm:flex">
            <div className="flex size-8 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-600">
              {user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="text-sm leading-tight">
              <div className="font-medium text-slate-800">{user.name}</div>
              <div className="text-xs text-slate-500">{user.email}</div>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={logout} icon={<LogOut className="size-4" />} aria-label="Sign out">
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
