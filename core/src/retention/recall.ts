// D-01 §3 step 5: internal predicted recall R(t). INTERNAL to scheduling and
// priority. It is never a displayed score (use demonstratedRetention for that).

import { DomainValidationError } from '../domain/errors.js';
import { daysBetween, formatLocalDate } from '../domain/localDate.js';
import type { LocalDate } from '../domain/localDate.js';
import type { RetentionState } from './state.js';

/** R = 2^(−Δt / H) = e^(−Δt · ln2 / H), where Δt is whole local days (decision G). */
export function recallAfter(elapsedDays: number, halfLifeDays: number): number {
  return Math.exp((-elapsedDays * Math.LN2) / halfLifeDays);
}

/** Whole local days from `from` to `to`. Throws if `to` is earlier (evidence out of order). */
export function elapsedDaysSince(from: LocalDate, to: LocalDate): number {
  const elapsed = daysBetween(from, to);
  if (elapsed < 0) {
    throw new DomainValidationError('INVALID_RETENTION_EVENT', 'Date is before the last evidence date', [
      `last evidence ${formatLocalDate(from)}`,
      `given ${formatLocalDate(to)}`,
    ]);
  }
  return elapsed;
}

/** Predicted probability of recall on `onDate`. R(t_last) = 1. Non-increasing in time. */
export function predictedRecall(state: RetentionState, onDate: LocalDate): number {
  return recallAfter(elapsedDaysSince(state.lastEvidenceDate, onDate), state.halfLifeDays);
}
