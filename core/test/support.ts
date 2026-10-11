/** Shared test helpers. Not part of the library. */
import assert from 'node:assert/strict';
import { addDays, parseLocalDate, type LocalDate } from '../src/time/local-date.ts';
import type { RetentionResponse } from '../src/retention/retention.ts';
import type { RevisionSchedule, ScheduleStatus } from '../src/scheduling/interval.ts';

export const ANCHOR: LocalDate = parseLocalDate('2026-01-01');

/** The local date `offset` days after the test anchor (Day `offset`). */
export function day(offset: number): LocalDate {
  return addDays(ANCHOR, offset);
}

export function response(correct: boolean, difficulty: number | null = 0, mappedLuCount = 1): RetentionResponse {
  return { correct, difficulty, mappedLuCount };
}

/** `correct` right answers and `wrong` wrong answers at difficulty `wrongDifficulty`. */
export function responses(correct: number, wrong: number, wrongDifficulty = 0): RetentionResponse[] {
  return [
    ...Array.from({ length: correct }, () => response(true)),
    ...Array.from({ length: wrong }, () => response(false, wrongDifficulty)),
  ];
}

/** Golden comparison of continuous values (D-22: within 1e-9 unless a looser tolerance is given). */
export function assertClose(actual: number, expected: number, tolerance = 1e-9, label = 'value'): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} ± ${tolerance}, got ${actual}`,
  );
}

/**
 * The same schedule with a non-active status: no due date and no I_sched (D-02 inv. 9, 14). An exited
 * schedule gets an exit date (its last assessment, else its anchor), as the exit transition records.
 */
export function withStatus(schedule: RevisionSchedule, status: Exclude<ScheduleStatus, 'active'>): RevisionSchedule {
  return {
    ...schedule,
    status,
    nextDueOn: null,
    scheduledIntervalDays: null,
    exitedOn: status === 'exited' ? (schedule.lastAssessedOn ?? schedule.anchorOn) : null,
  };
}

/** Fixed seed for every property test (D-22). */
export const PROPERTY_SEED = 20261010;
