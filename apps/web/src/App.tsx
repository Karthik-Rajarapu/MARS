import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { Me } from '@mars/contracts';
import { ApiError } from './api.ts';
import { useAuth } from './auth.tsx';
import { browserTimeZone } from './format.ts';
import { HeroNavContext, type NavCta } from './hero-nav.tsx';
import { LEGACY_SECTION_ROUTES, NAV_LINKS, navSectionFor, type HomeSection } from './home-sections.ts';
import { DashboardPage } from './pages/Dashboard.tsx';
import { QuizPage } from './pages/Quiz.tsx';
import { ResultPage } from './pages/Result.tsx';
import { SignIn } from './pages/SignIn.tsx';
import { StartJourney } from './pages/StartJourney.tsx';
import { SectionLink } from './section-nav.tsx';

export function App() {
  const auth = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Q-54: the dashboard hero renders into this slot and hands the top bar its call to action.
  const [heroSlot, setHeroSlot] = useState<HTMLElement | null>(null);
  const [cta, setCta] = useState<NavCta | null>(null);
  // Q-54, Q-55: the bar is on-dark on every page. Transparent only at the very top; once scrolled it gets a dark backdrop,
  // so content never shows through its text. React skips the render when the flag does not change.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 0);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  // Q-56: the home page reports the section in view; the bar underlines its link. Off the home page nothing is underlined.
  const [section, setSection] = useState<HomeSection | null>(null);
  const onHome = useLocation().pathname === '/';
  const activeNav = onHome && section !== null ? navSectionFor(section) : null;
  const heroNav = useMemo(() => ({ slot: heroSlot, setCta, setSection }), [heroSlot]);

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

  return (
    <HeroNavContext.Provider value={heroNav}>
      <header className={scrolled ? 'topbar scrolled' : 'topbar'}>
        <div className="topbar-inner">
          {/* Q-56: in-page anchors on the one-page home; from Quiz or Result they go to /#section. */}
          <SectionLink section="top" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            MARS
          </SectionLink>
          {hasJourney && (
            <nav className="nav" aria-label="Main">
              {NAV_LINKS.map((link) => (
                <SectionLink key={link.section} section={link.section} className={activeNav === link.section ? 'active' : undefined} ariaCurrent={activeNav === link.section}>
                  {link.label}
                </SectionLink>
              ))}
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
              {/* Q-56: the old pages are sections of the home page now. */}
              {Object.entries(LEGACY_SECTION_ROUTES).map(([path, to]) => (
                <Route key={path} path={path} element={<Navigate to={to} replace />} />
              ))}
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
