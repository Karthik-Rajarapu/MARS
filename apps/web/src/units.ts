/**
 * The dashboard's "What you are retaining" list (DASH-01). An exited unit is celebrated once on the quiz result and then
 * left out (EXIT-02; DESIGN_PRINCIPLES: "say so as a celebration and then stay quiet about it"). Pure, tested with
 * node:test; the status is the server's.
 */
import type { UnitView } from '@mars/contracts';
import { daysFrom, shortDate } from './format.ts';

/** The units still in review: every unit except the exited ones, in the server's order. */
export function unitsInReview<U extends Pick<UnitView, 'status'>>(units: readonly U[]): U[] {
  return units.filter((u) => u.status !== 'exited');
}

export const NOTHING_LOGGED = 'Nothing logged yet.';
export const ALL_LOCKED_IN = "Everything you've logged is locked in. Log new learning to start its reviews.";

/** What the list says when it shows no unit, or null when it shows some. */
export function unitsEmptyText(units: readonly Pick<UnitView, 'status'>[]): string | null {
  if (units.length === 0) return NOTHING_LOGGED;
  return unitsInReview(units).length === 0 ? ALL_LOCKED_IN : null;
}

/**
 * The "What you are retaining" ring (DASH-01), from server facts only, with no thresholds of its own:
 * - due: nextDueOn is today or earlier;
 * - retained: quizzed (demonstratedRetention is not null) and not due;
 * - notQuizzed: never quizzed and not due.
 * Exited units are left out of the ring (EXIT-02) and counted as `mastered`.
 */
export interface RetentionSegments {
  readonly retained: number;
  readonly due: number;
  readonly notQuizzed: number;
  readonly total: number;
  readonly mastered: number;
}

export type RetentionSegment = 'retained' | 'due' | 'notQuizzed';

/** One unit's segment. Local dates compare as strings ("YYYY-MM-DD"). */
export function retentionSegmentOf(unit: Pick<UnitView, 'nextDueOn' | 'demonstratedRetention'>, today: string): RetentionSegment {
  if (unit.nextDueOn !== null && unit.nextDueOn <= today) return 'due';
  return unit.demonstratedRetention === null ? 'notQuizzed' : 'retained';
}

export function retentionSegments(units: readonly Pick<UnitView, 'status' | 'nextDueOn' | 'demonstratedRetention'>[], today: string): RetentionSegments {
  const counts = { retained: 0, due: 0, notQuizzed: 0 };
  for (const unit of unitsInReview(units)) counts[retentionSegmentOf(unit, today)] += 1;
  return { ...counts, total: counts.retained + counts.due + counts.notQuizzed, mastered: units.length - unitsInReview(units).length };
}

/** The review checkpoints the hero's forgetting curve draws (the official 1/3/7/21 ladder). */
export const CURVE_DAYS = [1, 3, 7, 21] as const;
export type CurveDay = (typeof CURVE_DAYS)[number];

/**
 * The hero's next-review highlight, or null when nothing is in review or no review is scheduled.
 * The label always comes from the server's nextReviewOn. The point is visual only: the unit due soonest gives
 * nextDueOn − anchorOn, snapped to the nearest checkpoint (beyond 21 → 21, ties → the earlier one). Real intervals
 * can adapt or reset (D-02), so the snap never claims an exact ladder stage.
 */
export function nextReviewPoint(
  units: readonly Pick<UnitView, 'status' | 'nextDueOn' | 'anchorOn'>[],
  today: string,
  nextReviewOn: string | null,
): { day: CurveDay; label: string } | null {
  if (nextReviewOn === null) return null;
  const scheduled = unitsInReview(units).filter((u): u is typeof u & { nextDueOn: string } => u.nextDueOn !== null);
  if (scheduled.length === 0) return null;
  const soonest = scheduled.reduce((a, b) => (b.nextDueOn < a.nextDueOn ? b : a));
  const offset = daysFrom(soonest.anchorOn, soonest.nextDueOn);
  let day: CurveDay = CURVE_DAYS[0];
  for (const d of CURVE_DAYS) if (Math.abs(d - offset) < Math.abs(day - offset)) day = d;
  return { day, label: nextReviewLabel(nextReviewOn, today) };
}

/** "Next: tomorrow", "Next: in 3 days", then "Next: Sat 2 Jan" from a week out. */
export function nextReviewLabel(nextReviewOn: string, today: string): string {
  const days = daysFrom(today, nextReviewOn);
  if (days <= 0) return 'Next: today';
  if (days === 1) return 'Next: tomorrow';
  if (days < 7) return `Next: in ${days} days`;
  return `Next: ${shortDate(nextReviewOn)}`;
}
