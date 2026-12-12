import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHeroNav } from '../hero-nav.tsx';
import './Hero.css';

/** Top bar height (styles.css .topbar-inner): the bar counts as "over the hero" while the dark area reaches its middle. */
const TOPBAR_MIDDLE_PX = 32;

/**
 * Dark dashboard hero (audit Q-54). Visual only: the copy is fixed, and the next action and its
 * buttons come from the dashboard, which decides them exactly as before (DASH-01, DEBT-05). Rendered full width into the
 * app's hero slot, under the sticky top bar, which it switches to its on-dark style while the bar is over the dark band (the hero and `after`).
 */
export function Hero({ message, children, after }: { message: string; children: ReactNode; after?: ReactNode }) {
  const { slot, setOnDark } = useHeroNav();
  const darkArea = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = darkArea.current;
    if (target === null || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setOnDark(entry?.isIntersecting ?? false), {
      rootMargin: `-${TOPBAR_MIDDLE_PX}px 0px 0px 0px`,
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      setOnDark(false);
    };
  }, [slot, setOnDark]);

  if (slot === null) return null;
  return createPortal(
    // The dark band: the hero, then `after` (the readiness section), which continues the dark surface (Q-54).
    <div className="dark-band">
      <section className="hero-dark" aria-labelledby="hero-dark-title">
        <div className="hero-pill hero-pill-1" aria-hidden="true" />
        <div className="hero-pill hero-pill-2" aria-hidden="true" />
        <div className="hero-grain" aria-hidden="true" />
        <div className="hero-fade" aria-hidden="true" />
        <div className="hero-dark-content">
          {/* Static: the D-02 baseline ladder. */}
          <p className="hero-tag">SPACED REVISION · DAY 1 · 3 · 7 · 21</p>
          <h1 id="hero-dark-title" className="hero-headline">
            <span>Study Once.</span>
            <span className="hero-headline-accent">Remember It</span>
            <span>on Exam Day.</span>
          </h1>
          <p className="hero-subtitle">
            MARS schedules your revision on a Day 1 · 3 · 7 · 21 ladder and measures readiness from your quiz results, not guesswork.
          </p>
          {/* DASH-01: the next recommended action, the most prominent element after the headline (Q-54). */}
          <p className="hero-next">{message}</p>
          {children}
        </div>
      </section>
      {after}
      {/* The whole band above its final fade to the light page: observed to switch the top bar's style. */}
      <div className="dark-band-area" ref={darkArea} aria-hidden="true" />
    </div>,
    slot,
  );
}
