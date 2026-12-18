import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Lock } from 'lucide-react';
import { Button, Field } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { errorMessage } from '@/services/api';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  if (user) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Login failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-sidebar px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">FI</div>
          <h1 className="text-xl font-semibold text-white">Finnish Content Assistant</h1>
          <p className="mt-1 text-sm text-slate-400">Sign in to manage today&apos;s content</p>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-xl bg-white p-6 shadow-xl">
          <Field label="Username or email" htmlFor="email">
            <input id="email" type="text" autoCapitalize="none" spellCheck={false} autoComplete="username" required className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" htmlFor="password">
            <input id="password" type="password" autoComplete="current-password" required className="field" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" className="w-full" loading={busy} icon={<Lock className="size-4" />}>
            Sign in
          </Button>
        </form>
        <p className="mt-4 text-center text-xs text-slate-500">The admin account is created by <code>npm run db:seed</code> from backend/.env</p>
      </div>
    </div>
  );
}
