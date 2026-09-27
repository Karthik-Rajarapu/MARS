// Local calendar dates and whole-day arithmetic (decision G, D-01 §4).
//
// A LocalDate is a date in the student's own calendar. Converting instants and
// timezones into LocalDates is the application layer's job. The core only ever
// sees dates and counts whole days between them. Proleptic Gregorian calendar,
// years 1..9999. Pure integer arithmetic: no Date object, no clock, no timezone.

import { DomainValidationError } from './errors.js';

declare const localDateBrand: unique symbol;
declare const dayNumberBrand: unique symbol;

export type LocalDate = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly [localDateBrand]: true;
};

/** Whole days since 1970-01-01 (day 0). */
export type DayNumber = number & { readonly [dayNumberBrand]: true };

const MIN_YEAR = 1;
const MAX_YEAR = 9999;
const MONTHS_PER_YEAR = 12;
const FEBRUARY = 2;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Constants of the days-from-civil algorithm (H. Hinnant, "chrono-Compatible Low-Level Date Algorithms").
const DAYS_PER_ERA = 146_097; // days in a 400-year Gregorian cycle
const YEARS_PER_ERA = 400;
const DAYS_FROM_ERA_START_TO_EPOCH = 719_468; // 0000-03-01 → 1970-01-01

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === FEBRUARY && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1] ?? 0;
}

function invalid(message: string, details: readonly string[] = []): DomainValidationError {
  return new DomainValidationError('INVALID_LOCAL_DATE', message, details);
}

/** Validated constructor from an explicit year/month/day. */
export function localDate(year: number, month: number, day: number): LocalDate {
  const valid =
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= MIN_YEAR &&
    year <= MAX_YEAR &&
    month >= 1 &&
    month <= MONTHS_PER_YEAR &&
    day >= 1 &&
    day <= daysInMonth(year, month);
  if (!valid) throw invalid('Not a valid calendar date in years 1..9999', [`${year}-${month}-${day}`]);
  return Object.freeze({ year, month, day }) as LocalDate;
}

/** Parses strict ISO `YYYY-MM-DD`. */
export function parseLocalDate(text: string): LocalDate {
  const match = ISO_DATE.exec(text);
  if (!match) throw invalid('Expected YYYY-MM-DD', [text]);
  return localDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** Formats as ISO `YYYY-MM-DD`. */
export function formatLocalDate(date: LocalDate): string {
  const pad = (value: number, width: number) => String(value).padStart(width, '0');
  return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/** Converts a date to its integer day number (days since 1970-01-01). */
export function toDayNumber(date: LocalDate): DayNumber {
  const marchBasedYear = date.month <= FEBRUARY ? date.year - 1 : date.year;
  const era = Math.floor(marchBasedYear / YEARS_PER_ERA);
  const yearOfEra = marchBasedYear - era * YEARS_PER_ERA;
  const marchBasedMonth = date.month > FEBRUARY ? date.month - 3 : date.month + 9;
  const dayOfYear = Math.floor((153 * marchBasedMonth + 2) / 5) + date.day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return (era * DAYS_PER_ERA + dayOfEra - DAYS_FROM_ERA_START_TO_EPOCH) as DayNumber;
}

/** Converts an integer day number back to a validated date. */
export function fromDayNumber(dayNumber: number): LocalDate {
  if (!Number.isInteger(dayNumber)) throw invalid('Day number must be an integer', [String(dayNumber)]);
  const shifted = dayNumber + DAYS_FROM_ERA_START_TO_EPOCH;
  const era = Math.floor(shifted / DAYS_PER_ERA);
  const dayOfEra = shifted - era * DAYS_PER_ERA;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const marchBasedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * marchBasedMonth + 2) / 5) + 1;
  const month = marchBasedMonth < 10 ? marchBasedMonth + 3 : marchBasedMonth - 9;
  const year = yearOfEra + era * YEARS_PER_ERA + (month <= FEBRUARY ? 1 : 0);
  return localDate(year, month, day);
}

/** Whole local calendar days from `from` to `to` (negative if `to` is earlier). Same day = 0. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** Adds a whole number of days (may be negative). */
export function addDays(date: LocalDate, days: number): LocalDate {
  if (!Number.isInteger(days)) throw invalid('Only whole days can be added', [String(days)]);
  return fromDayNumber(toDayNumber(date) + days);
}

export function isSameLocalDay(a: LocalDate, b: LocalDate): boolean {
  return daysBetween(a, b) === 0;
}

/** -1 if a is before b, 0 if the same day, 1 if after. */
export function compareLocalDates(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  const difference = daysBetween(b, a);
  return difference < 0 ? -1 : difference > 0 ? 1 : 0;
}
