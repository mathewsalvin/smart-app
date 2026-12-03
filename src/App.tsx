import { useCallback, useEffect, useState } from 'react';
import type { User } from '../shared/types';
import { api, session, setUnauthorizedHandler } from './api';
import LoginPage from './components/LoginPage';
import Workspace from './Workspace';

/** Session gate: no valid token means the login page; the server is the source of truth for who the user is. */
export default function App() {
  // undefined = still checking a stored session, null = signed out
  const [user, setUser] = useState<User | null | undefined>(session.get() ? undefined : null);

  const signedOut = useCallback(() => { session.clear(); setUser(null); }, []);

  useEffect(() => {
    setUnauthorizedHandler(signedOut);
    if (!session.get()) return;
    api.me().then(setUser).catch(signedOut);
  }, [signedOut]);

  const signOut = async () => {
    try { await api.logout(); } catch { /* the local session is cleared either way */ }
    signedOut();
  };

  if (user === undefined) return <div className="p-10 text-center text-sm text-slate-500">Loading…</div>;
  if (user === null) {
    return <LoginPage onSignedIn={(token, u) => { session.set(token); setUser(u); }} />;
  }
  // key: a different user always gets fresh views, filters and open panels
  return <Workspace key={user.id} me={user} onSignOut={signOut} />;
}
