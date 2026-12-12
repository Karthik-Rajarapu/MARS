import type { JourneyProgress } from '@mars/contracts';
import { subjectCards, type SubjectCard } from '../subject-cards.ts';
import { SubjectCarousel } from './SubjectCarousel.tsx';
import './Hero.css';
import './ReadinessSection.css';

/**
 * Dark "Exam Readiness" section under the hero (DASH-01 items 2–3; audit Q-54). Visual only: the subjects and their
 * numbers come from GET /journey/progress, shown as in the Progress section. Continues the hero's dark surface (Q-55).
 */
export function ReadinessSection({
  progress,
  error,
  onOpen,
}: {
  progress: JourneyProgress | null;
  error: string | null;
  onOpen: (card: SubjectCard) => void;
}) {
  return (
    <section id="readiness" className="readiness-dark" aria-labelledby="readiness-dark-title">
      <div className="hero-pill readiness-pill readiness-pill-1" aria-hidden="true" />
      <div className="hero-pill readiness-pill readiness-pill-2" aria-hidden="true" />
      <div className="readiness-fade" aria-hidden="true" />
      <div className="readiness-dark-content">
        <p className="readiness-tag" aria-hidden="true">02 · EXAM READINESS</p>
        <h2 id="readiness-dark-title" className="readiness-title">
          Exam Readiness
        </h2>
        <p className="readiness-subtitle">
          Every subject, <span className="readiness-accent">measured</span> by what you actually remember
        </p>
        {progress !== null ? (
          <SubjectCarousel cards={subjectCards(progress.chapters)} onOpen={onOpen} />
        ) : error !== null ? (
          <p className="readiness-note">{error}</p>
        ) : (
          <p className="readiness-note">Loading subjects…</p>
        )}
      </div>
    </section>
  );
}
