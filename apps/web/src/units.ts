/**
 * The dashboard's "What you are retaining" list (DASH-01). An exited unit is celebrated once on the quiz result and then
 * left out (EXIT-02; DESIGN_PRINCIPLES: "say so as a celebration and then stay quiet about it"). Pure, tested with
 * node:test; the status is the server's.
 */
import type { UnitView } from '@mars/contracts';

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
