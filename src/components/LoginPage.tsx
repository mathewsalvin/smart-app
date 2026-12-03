import { useEffect, useState } from 'react';
import { LifeBuoy, LogIn, ShieldCheck, UserRound } from 'lucide-react';
import type { User } from '../../shared/types';
import { api } from '../api';

const DEMO_PASSWORD = 'demo123';

export default function LoginPage({ onSignedIn }: { onSignedIn: (token: string, user: User) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [demo, setDemo] = useState<User[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api.demoAccounts().then(setDemo).catch(() => {}); }, []);

  const signIn = async (e: string, p: string) => {
    setBusy(true); setError('');
    try {
      const res = await api.login(e, p);
      onSignedIn(res.token, res.user);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const field = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200';
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-slate-50 to-indigo-50 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="grid h-12 w-12 place-items-center rounded-xl bg-indigo-600 text-white shadow"><LifeBuoy className="h-7 w-7" /></span>
          <h1 className="mt-3 text-2xl font-bold">Smart Support</h1>
          <p className="text-sm text-slate-500">Sign in to your support workspace</p>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); void signIn(email, password); }}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <label className="block text-sm font-medium">Work email
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="you@thoughtline.example" className={field} />
          </label>
          <label className="block text-sm font-medium">Password
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
          </label>
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
            <LogIn className="h-4 w-4" /> {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="mt-5">
          <div className="mb-2 flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-slate-400">
            <span className="h-px flex-1 bg-slate-200" /> Demo access <span className="h-px flex-1 bg-slate-200" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {demo.map((u) => (
              <button key={u.id} disabled={busy} onClick={() => signIn(u.email, DEMO_PASSWORD)}
                className="group rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-indigo-400 hover:shadow disabled:opacity-60">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-800 text-sm font-bold text-white">{u.avatar}</span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{u.name}</div>
                    <div className="flex items-center gap-1 text-xs text-slate-500">
                      {u.role === 'TEAM_LEAD' ? <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" /> : <UserRound className="h-3.5 w-3.5" />}
                      {u.role === 'TEAM_LEAD' ? 'Team Lead' : 'Support Agent'}
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  {u.role === 'TEAM_LEAD' ? 'Whole-team queue, SLA breaches, resolve incidents.' : 'My queue and unclaimed urgent tickets.'}
                </p>
                <span className="mt-2 inline-block text-xs font-semibold text-indigo-700 group-hover:underline">Sign in with one click →</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-center text-xs text-slate-400">
            Seeded employees use the password <code className="rounded bg-slate-100 px-1 font-mono">{DEMO_PASSWORD}</code>
          </p>
        </div>
      </div>
    </div>
  );
}
