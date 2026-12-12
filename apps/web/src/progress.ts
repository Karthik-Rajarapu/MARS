/**
 * Progress section wording (RDY-03, DASH-01a). Pure, tested with node:test. Every state comes from the server
 * (unit status, assessed flag, days until the attempt); the only comparison here is "next review is today or earlier",
 * which the page needs because it reads stored state without day catch-up.
 */
import type { JourneyProgress, ProgressChapter, ProgressTopic, ProgressUnit } from '@mars/contracts';
import { masteryName, percent, shortDate } from './format.ts';
import { chapterDisplay, COMPONENTS, NOT_YET_ASSESSED } from './readiness.ts';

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
      return isDueNow(unit, today) ? `${level} · due now` : `${level} · next review ${shortDate(unit.nextDueOn)}`;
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

/** An in-review unit whose next review is today or earlier (`today` is the server's local date). */
export function isDueNow(unit: Pick<ProgressUnit, 'status' | 'nextDueOn'>, today: string): boolean {
  return unit.status === 'in_review' && unit.nextDueOn !== null && unit.nextDueOn <= today;
}

/** RDY-03 drill-down: the chapters the student has started and the rest, by the server's `started` flag only. */
export function splitByStarted(chapters: readonly ProgressChapter[]): { started: ProgressChapter[]; notStarted: ProgressChapter[] } {
  return { started: chapters.filter((c) => c.started), notStarted: chapters.filter((c) => !c.started) };
}

export interface TopicCounts {
  readonly total: number;
  readonly lockedIn: number;
  readonly inReview: number;
  readonly notStarted: number;
  readonly comingSoon: number;
}

/** RDY-03 drill-down: a topic's units counted by the server's status. Nothing is inferred. */
export function topicCounts(topic: Pick<ProgressTopic, 'units'>): TopicCounts {
  const count = (s: ProgressUnit['status']) => topic.units.filter((u) => u.status === s).length;
  return { total: topic.units.length, lockedIn: count('locked_in'), inReview: count('in_review'), notStarted: count('not_started'), comingSoon: count('coming_soon') };
}

/** "4 units · 3 locked in · 1 in review", or "5 units · not started" when none is in review or locked in. */
export function topicCountText(topic: Pick<ProgressTopic, 'units'>): string {
  const c = topicCounts(topic);
  const units = `${c.total} ${c.total === 1 ? 'unit' : 'units'}`;
  const parts = [c.lockedIn > 0 ? `${c.lockedIn} locked in` : null, c.inReview > 0 ? `${c.inReview} in review` : null].filter((p) => p !== null);
  return parts.length === 0 ? `${units} · not started` : [units, ...parts].join(' · ');
}

export interface ComponentBar {
  readonly label: string;
  /** A percentage, or the Q-36/Q-46 text (never 0% for missing content). */
  readonly value: string;
  /** The bar's fill in [0, 1]; null when the value is text, so no bar is drawn. */
  readonly fraction: number | null;
}

/** RDY-03: the chapter's components as displayed, with a bar only for numeric values. Empty when not assessed. */
export function componentBars(chapter: Pick<ProgressChapter, 'readiness'>): ComponentBar[] {
  if (chapter.readiness === null) return [];
  const view = chapterDisplay(chapter.readiness);
  const raw = chapter.readiness.components;
  if (!view.assessed || raw === null) return [];
  return view.components.map((c, i) => {
    const value = raw[COMPONENTS[i]!.key];
    return { label: c.label, value: c.value, fraction: typeof value === 'number' ? value : null };
  });
}
