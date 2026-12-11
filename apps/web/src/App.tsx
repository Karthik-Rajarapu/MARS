import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import type { Me } from '@mars/contracts';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import { browserTimeZone } from './format.ts';
import { DashboardPage } from './pages/Dashboard.tsx';
import { LogLearningPage } from './pages/LogLearning.tsx';
import { ProgressPage } from './pages/Progress.tsx';
import { QuizPage } from './pages/Quiz.tsx';
import { ResultPage } from './pages/Result.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { StartJourney } from './pages/StartJourney.tsx';

export function App() {
  const auth = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setMe(await auth.api.get<Me>('/me'));
    } catch (e) {
      // First sign-in: register with the browser's timezone, captured automatically (D-27 §2). POST /me is idempotent and
      // never changes a timezone already saved, so existing students keep theirs.
      if (e instanceof ApiError && e.code === 'not_registered') {
        try {
          setMe(await auth.api.post<Me>('/me', { timezone: browserTimeZone() }));
        } catch (registerError) {
          if (!(registerError instanceof ApiError && registerError.status === 401)) setError((registerError as Error).message);
        }
      }
      // P1-4: a 401 has already sent the student to sign in (auth.tsx); it is not an error to show here.
      else if (!(e instanceof ApiError && e.status === 401)) setError((e as Error).message);
    }
  }, [auth]);

  useEffect(() => {
    if (auth.signedIn) void refresh();
  }, [auth.signedIn, refresh]);

  const hasJourney = auth.signedIn && me !== null && me.journey !== null;
  const navClass = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : undefined);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link to="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            MARS
          </Link>
          {hasJourney && (
            <nav className="nav" aria-label="Main">
              <NavLink to="/" end className={navClass}>
                Dashboard
              </NavLink>
              <NavLink to="/log" className={navClass}>
                Log learning
              </NavLink>
              <NavLink to="/progress" className={navClass}>
                Progress
              </NavLink>
            </nav>
          )}
          {auth.signedIn && (
            <button className="link signout" onClick={() => void auth.signOut()}>
              Sign out
            </button>
          )}
        </div>
      </header>
      <div className="shell">
        <main>
          {error !== null && <p className="error">{error}</p>}
          {!auth.signedIn ? (
            <SignIn />
          ) : me === null ? (
            <p className="muted">Loading…</p>
          ) : me.journey === null ? (
            <StartJourney onStarted={refresh} />
          ) : (
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/progress" element={<ProgressPage />} />
              <Route path="/log" element={<LogLearningPage />} />
              <Route path="/quiz/:quizId" element={<QuizPage userId={me.userId} />} />
              <Route path="/result/:quizId" element={<ResultPage />} />
              <Route path="*" element={<DashboardPage />} />
            </Routes>
          )}
        </main>
      </div>
    </>
  );
}
