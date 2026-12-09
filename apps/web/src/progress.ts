/**
 * Progress page wording (RDY-03, DASH-01). Pure, tested with node:test. Every state comes from the server
 * (unit status, assessed flag, days until the attempt); the only comparison here is "next review is today or earlier",
 * which the page needs because it reads stored state without day catch-up.
 */
import type { JourneyProgress, ProgressChapter, ProgressUnit } from '@mars/contracts';
import { masteryName, percent, shortDate } from './format.ts';
import { chapterDisplay, NOT_YET_ASSESSED } from './readiness.ts';

export const COMING_SOON = 'Questions coming soon';
export const NOT_STARTED = 'Not started';
export const LOCKED_IN = 'Locked in';
export const ATTEMPT_PASSED = 'Attempt date has passed';

/** Mastery levels 1–4 read "Level N"; level 0 is the existing "Not yet demonstrated". */
export function levelLabel(level: number): string {
  return level >= 1 && level <= 4 ? `Level ${level}` : masteryName(level);
}

/** A unit's status line. `today` is the server's local date; a review due today or earlier reads "due now". */
export function unitStatusLabel(unit: ProgressUnit, today: string): string {
  switch (unit.status) {
    case 'coming_soon':
      return COMING_SOON;
    case 'not_started':
      return NOT_STARTED;
    case 'locked_in':
      return LOCKED_IN;
    case 'in_review': {
      const level = levelLabel(unit.masteryLevel ?? 0);
      if (unit.nextDueOn === null) return level;
      return unit.nextDueOn <= today ? `${level} · due now` : `${level} · next review ${shortDate(unit.nextDueOn)}`;
    }
  }
}

export interface SubjectSummary {
  readonly title: string;
  /** A percentage, or "Not yet assessed" (never 0%). */
  readonly readiness: string;
  readonly coverage: string;
  readonly mainWeakness: string;
  /** The chapter's components (Q-36, Q-46 labels included); empty when not assessed. */
  readonly components: readonly string[];
}

export function subjectSummary(chapter: ProgressChapter): SubjectSummary {
  if (chapter.readiness === null) return { title: chapter.title, readiness: NOT_YET_ASSESSED, coverage: '—', mainWeakness: '—', components: [] };
  const view = chapterDisplay(chapter.readiness);
  if (!view.assessed) return { title: chapter.title, readiness: view.text, coverage: '—', mainWeakness: '—', components: [] };
  return {
    title: chapter.title,
    readiness: view.readiness,
    coverage: view.coverage,
    mainWeakness: chapter.readiness.mainWeakness ?? '—',
    components: view.components.map((x) => `${x.label} ${x.value}`),
  };
}

export function startedText(chapters: readonly ProgressChapter[]): string {
  return `${chapters.filter((c) => c.started).length} of ${chapters.length} subjects started`;
}

/** Days until the attempt. A passed date shows only the notice: what follows it is undecided (D-11). */
export function attemptText(daysUntilAttempt: number): string {
  if (daysUntilAttempt < 0) return ATTEMPT_PASSED;
  if (daysUntilAttempt === 0) return 'Attempt is today';
  return daysUntilAttempt === 1 ? '1 day until your attempt' : `${daysUntilAttempt} days until your attempt`;
}

export function overallText(readiness: JourneyProgress['readiness']): string {
  return readiness.status === 'assessed' ? percent(readiness.overall) : NOT_YET_ASSESSED;
}
