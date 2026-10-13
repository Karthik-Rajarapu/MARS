import { useCallback, useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import type { Me } from '@mars/contracts';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import { Home } from './pages/Home.tsx';
import { Register } from './pages/Register.tsx';
import { SignIn } from './pages/SignIn.tsx';

export function App() {
  const auth = useAuth();
  const [me, setMe] = useState<Me | null | 'unregistered'>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setMe(await auth.api.get<Me>('/me'));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not_registered') setMe('unregistered');
      else if (e instanceof ApiError && e.status === 401) await auth.signOut();
      else setError((e as Error).message);
    }
  }, [auth]);

  useEffect(() => {
    if (auth.signedIn) void refresh();
  }, [auth.signedIn, refresh]);

  return (
    <div className="shell">
      <header className="top">
        <strong>MARS</strong>
        <span className="muted">Learn anywhere. Prove it. Retain it.</span>
        {auth.signedIn && (
          <button className="link" onClick={() => void auth.signOut()}>
            Sign out
          </button>
        )}
      </header>
      <main>
        {error !== null && <p className="error">{error}</p>}
        {!auth.signedIn ? (
          <SignIn />
        ) : me === null ? (
          <p className="muted">Loading…</p>
        ) : me === 'unregistered' ? (
          <Register onDone={refresh} />
        ) : (
          <Routes>
            <Route path="*" element={<Home me={me} onChange={refresh} />} />
          </Routes>
        )}
      </main>
    </div>
  );
}
