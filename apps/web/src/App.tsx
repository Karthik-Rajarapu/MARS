import { useCallback, useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import type { Me } from '@mars/contracts';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import { DashboardPage } from './pages/Dashboard.tsx';
import { LogLearningPage } from './pages/LogLearning.tsx';
import { ProgressPage } from './pages/Progress.tsx';
import { QuizPage } from './pages/Quiz.tsx';
import { Register } from './pages/Register.tsx';
import { ResultPage } from './pages/Result.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { StartJourney } from './pages/StartJourney.tsx';

export function App() {
  const auth = useAuth();
  const [me, setMe] = useState<Me | null | 'unregistered'>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setMe(await auth.api.get<Me>('/me'));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not_registered') setMe('unregistered');
      // P1-4: a 401 has already sent the student to sign in (auth.tsx); it is not an error to show here.
      else if (!(e instanceof ApiError && e.status === 401)) setError((e as Error).message);
    }
  }, [auth]);

  useEffect(() => {
    if (auth.signedIn) void refresh();
  }, [auth.signedIn, refresh]);

  return (
    <div className="shell">
      <header className="top">
        <Link to="/">
          <strong>MARS</strong>
        </Link>
        <span className="muted">Learn anywhere. Prove it. Retain it.</span>
        {auth.signedIn && me !== null && me !== 'unregistered' && me.journey !== null && <Link to="/progress">Progress</Link>}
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
  );
}
