/**
 * Local calendar dates as pure integer arithmetic (D-22 consequences; decision G).
 *
 * The core measures time only in whole local calendar days. Converting instants and
 * timezones to local dates is the application layer's job [A-01]; nothing here reads a clock.
 */
import { InvalidInputError } from '../errors.ts';

declare const localDateBrand: unique symbol;

/** An ISO calendar date `YYYY-MM-DD` (years 0001–9999) that has been validated. */
export type LocalDate = string & { readonly [localDateBrand]: true };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Validates `YYYY-MM-DD` and returns it as a LocalDate.
 *
 * The LocalDate brand exists only at compile time. Every calendar computation therefore
 * re-validates its inputs at runtime (through toDayNumber), so a malformed or impossible
 * string can never reach the arithmetic and produce NaN (post-milestone audit F3).
 */
export function parseLocalDate(value: string): LocalDate {
  if (typeof value !== 'string') {
    throw new InvalidInputError(`Not an ISO local date (YYYY-MM-DD): ${String(value)}`);
  }
  const match = ISO_DATE.exec(value);
  if (match === null) {
    throw new InvalidInputError(`Not an ISO local date (YYYY-MM-DD): "${value}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new InvalidInputError(`Not a valid calendar date: "${value}"`);
  }
  return value as LocalDate;
}

/** Runtime check that a value typed as LocalDate really is one; throws InvalidInputError otherwise. */
export function assertLocalDate(value: LocalDate, name: string): void {
  try {
    parseLocalDate(value);
  } catch (error: unknown) {
    if (error instanceof InvalidInputError) {
      throw new InvalidInputError(`${name}: ${error.message}`);
    }
    throw error;
  }
}

/**
 * Days since 1970-01-01 in the proleptic Gregorian calendar.
 * Integer-only algorithm (H. Hinnant, "days_from_civil"). The input is validated first, so
 * every date computation in the core (daysBetween, addDays, minLocalDate) rejects invalid dates.
 */
export function toDayNumber(date: LocalDate): number {
  parseLocalDate(date);
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const year = Number(date.slice(0, 4)) - (month <= 2 ? 1 : 0);
  const era = Math.floor(year / 400);
  const yearOfEra = year - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

const MIN_DAY_NUMBER = toDayNumber(parseLocalDate('0001-01-01'));
const MAX_DAY_NUMBER = toDayNumber(parseLocalDate('9999-12-31'));

/** Inverse of toDayNumber (H. Hinnant, "civil_from_days"). */
export function fromDayNumber(dayNumber: number): LocalDate {
  if (!Number.isSafeInteger(dayNumber) || dayNumber < MIN_DAY_NUMBER || dayNumber > MAX_DAY_NUMBER) {
    throw new InvalidInputError(`Day number out of supported range: ${dayNumber}`);
  }
  const z = dayNumber + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) /
      365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return iso as LocalDate;
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** The date `days` whole days after `date` (`days` may be negative). */
export function addDays(date: LocalDate, days: number): LocalDate {
  if (!Number.isSafeInteger(days)) {
    throw new InvalidInputError(`Day offset must be an integer: ${days}`);
  }
  return fromDayNumber(toDayNumber(date) + days);
}

/** The earlier of two dates. */
export function minLocalDate(a: LocalDate, b: LocalDate): LocalDate {
  return toDayNumber(a) <= toDayNumber(b) ? a : b;
}
