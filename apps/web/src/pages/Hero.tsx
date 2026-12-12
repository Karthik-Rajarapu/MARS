import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHeroNav } from '../hero-nav.tsx';
import './Hero.css';

/**
 * Dashboard hero (audit Q-54). Visual only: the copy is fixed, and the next action and its
 * buttons come from the dashboard, which decides them exactly as before (DASH-01, DEBT-05). Rendered full width into the
 * app's hero slot, under the sticky top bar, followed by `after` (the readiness section) on the same dark surface (Q-55).
 */
export function Hero({ message, children, after }: { message: string; children: ReactNode; after?: ReactNode }) {
  const { slot } = useHeroNav();

  if (slot === null) return null;
  return createPortal(
    // The hero, then `after` (the readiness section), on one continuous dark surface (Q-54, Q-55).
    <>
      <section id="top" className="hero-dark home-section" aria-labelledby="hero-dark-title">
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
    </>,
    slot,
  );
}
