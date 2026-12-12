import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import type { Me } from '@mars/contracts';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import { browserTimeZone } from './format.ts';
import { HeroNavContext, type NavCta } from './hero-nav.tsx';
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
  // Q-54: the dashboard hero renders into this slot and sets the top bar's on-dark state and call to action.
  const [heroSlot, setHeroSlot] = useState<HTMLElement | null>(null);
  const [onDark, setOnDark] = useState(false);
  const [cta, setCta] = useState<NavCta | null>(null);
  // Q-54: over the dark band the bar is transparent only at the very top; once scrolled it gets a dark backdrop, so the
  // sections under it never show through its text. React skips the render when the flag does not change.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const heroNav = useMemo(() => ({ slot: heroSlot, setOnDark, setCta }), [heroSlot]);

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
    <HeroNavContext.Provider value={heroNav}>
      <header className={['topbar', onDark && 'on-dark', onDark && scrolled && 'scrolled'].filter(Boolean).join(' ')}>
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
          {cta !== null && (
            <button className="nav-cta" disabled={cta.disabled} onClick={cta.onClick}>
              {cta.label}
            </button>
          )}
          {auth.signedIn && (
            <button className="link signout" onClick={() => void auth.signOut()}>
              Sign out
            </button>
          )}
        </div>
      </header>
      <main>
        {/* Q-54: full-width slot for the dashboard hero, outside the 1120px column but inside the main landmark. */}
        <div ref={setHeroSlot} className="hero-slot" />
        <div className="shell">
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
        </div>
      </main>
    </HeroNavContext.Provider>
  );
}
