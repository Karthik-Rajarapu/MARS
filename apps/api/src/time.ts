/** Local-day handling (A-01, D-09 §3.3): the server clock and the student's IANA timezone give the local date. */
import { parseLocalDate, type LocalDate } from '@mars/core';

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

const DAY_MS = 86_400_000;

/**
 * Dev-only demo clock (DEMO_CLOCK=enabled): the injected clock plus a whole-day offset that only grows.
 * Not a second time source: `now` always reads `base`. Whole UTC days of 24 h keep the time of day; the
 * student's local date (A-01) follows from it. The offset is in memory, so a restart resets it.
 */
export interface DemoClock {
  readonly now: Clock;
  /** Moves forward by `days` ≥ 1 whole days; never backwards. Returns the new time. */
  advanceDays(days: number): Date;
}

export function createDemoClock(base: Clock): DemoClock {
  let offsetDays = 0;
  const now: Clock = () => new Date(base().getTime() + offsetDays * DAY_MS);
  return {
    now,
    advanceDays(days) {
      if (!Number.isInteger(days) || days < 1) throw new RangeError('The demo clock moves forward by whole days only');
      offsetDays += days;
      return now();
    },
  };
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function localDateOf(instant: Date, timeZone: string): LocalDate {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return parseLocalDate(`${get('year')}-${get('month')}-${get('day')}`);
}
