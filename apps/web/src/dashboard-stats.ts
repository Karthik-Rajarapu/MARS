import type { Dashboard, JourneyProgress } from '@mars/contracts';
import { percent } from './format.ts';

/**
 * The dashboard's stat row (audit Q-55): three values already in the dashboard and progress responses, never invented.
 * Not yet assessed is "—", never 0% (DESIGN §4). A value that is still loading, or failed to load, is "—" as well.
 */
export interface StatCard {
  readonly key: 'readiness' | 'lockedIn' | 'days';
  /** The big number, or "—" when there is none to show. */
  readonly value: string;
  /** The mono label under it. */
  readonly label: string;
  /** True when value is "—". */
  readonly none: boolean;
  /** Opens Progress (shown with the ↗ link mark). */
  readonly opensProgress: boolean;
  /** The card's full accessible name. */
  readonly ariaLabel: string;
}

export const NOT_YET_ASSESSED_LABEL = 'NOT YET ASSESSED';
export const ATTEMPT_PASSED_LABEL = 'ATTEMPT DATE PASSED';
const NONE = '—';
const OPENS = ' Opens Progress.';

/** Units locked in (EXIT-01) across the whole syllabus, counted as in the Progress section. */
export function lockedInCount(progress: Pick<JourneyProgress, 'chapters'>): number {
  let n = 0;
  for (const c of progress.chapters) for (const t of c.topics) for (const u of t.units) if (u.status === 'locked_in') n += 1;
  return n;
}

export function statCards(readiness: Dashboard['readiness'], progress: JourneyProgress | null): StatCard[] {
  const ready: StatCard =
    readiness.status === 'assessed'
      ? { key: 'readiness', value: percent(readiness.overall), label: 'READINESS', none: false, opensProgress: true, ariaLabel: `Readiness ${percent(readiness.overall)}.${OPENS}` }
      : { key: 'readiness', value: NONE, label: NOT_YET_ASSESSED_LABEL, none: true, opensProgress: true, ariaLabel: `Readiness not yet assessed.${OPENS}` };

  const locked = progress === null ? null : lockedInCount(progress);
  const lockedIn: StatCard = {
    key: 'lockedIn',
    value: locked === null ? NONE : String(locked),
    label: 'TOPICS LOCKED IN',
    none: locked === null,
    opensProgress: true,
    ariaLabel: locked === null ? `Topics locked in: not loaded.${OPENS}` : `Topics locked in: ${locked}.${OPENS}`,
  };

  return [ready, lockedIn, daysCard(progress === null ? null : progress.daysUntilAttempt)];
}

/** Days to the exam. A passed date is "—" with the notice, never a negative number (D-11). */
function daysCard(days: number | null): StatCard {
  const base = { key: 'days', opensProgress: false } as const;
  if (days === null) return { ...base, value: NONE, label: 'DAYS TO EXAM', none: true, ariaLabel: 'Days to exam: not loaded.' };
  if (days < 0) return { ...base, value: NONE, label: ATTEMPT_PASSED_LABEL, none: true, ariaLabel: 'Attempt date has passed.' };
  if (days === 0) return { ...base, value: '0', label: 'EXAM TODAY', none: false, ariaLabel: 'Exam today.' };
  const label = days === 1 ? 'DAY TO EXAM' : 'DAYS TO EXAM';
  return { ...base, value: String(days), label, none: false, ariaLabel: `${days} ${days === 1 ? 'day' : 'days'} to exam.` };
}
