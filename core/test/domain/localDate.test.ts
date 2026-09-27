import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  DomainValidationError,
  addDays,
  compareLocalDates,
  daysBetween,
  formatLocalDate,
  fromDayNumber,
  isSameLocalDay,
  localDate,
  parseLocalDate,
  toDayNumber,
} from '../../src/index.js';
import type { LocalDate } from '../../src/index.js';
import { PROPERTY_RUN } from '../support/property.js';

const isInvalidDate = (error: unknown) => error instanceof DomainValidationError && error.code === 'INVALID_LOCAL_DATE';

// Supported range: 0001-01-01 .. 9999-12-31.
const MIN_DAY = toDayNumber(localDate(1, 1, 1));
const MAX_DAY = toDayNumber(localDate(9999, 12, 31));
const anyLocalDate = fc.integer({ min: MIN_DAY, max: MAX_DAY }).map((n) => fromDayNumber(n));

describe('LocalDate construction and validation', () => {
  it('keeps an explicit year/month/day representation', () => {
    const d = localDate(2026, 9, 27);
    assert.deepEqual({ year: d.year, month: d.month, day: d.day }, { year: 2026, month: 9, day: 27 });
  });

  it('is immutable', () => {
    const d = localDate(2026, 9, 27);
    assert.ok(Object.isFrozen(d));
  });

  it('rejects out-of-range or non-integer components', () => {
    const bad: ReadonlyArray<readonly [number, number, number]> = [
      [2026, 0, 1],
      [2026, 13, 1],
      [2026, 1, 0],
      [2026, 1, 32],
      [2026, 4, 31],
      [2026, 2, 29], // 2026 is not a leap year
      [1900, 2, 29], // century, not divisible by 400
      [0, 1, 1],
      [10000, 1, 1],
      [2026.5, 1, 1],
      [2026, 1.5, 1],
      [2026, 1, Number.NaN],
    ];
    for (const [y, m, d] of bad) {
      assert.throws(() => localDate(y, m, d), isInvalidDate, `${y}-${m}-${d}`);
    }
  });

  it('accepts leap days in leap years', () => {
    assert.doesNotThrow(() => localDate(2024, 2, 29));
    assert.doesNotThrow(() => localDate(2000, 2, 29));
  });

  it('parses and formats ISO YYYY-MM-DD strictly', () => {
    assert.deepEqual(parseLocalDate('2026-09-27'), localDate(2026, 9, 27));
    assert.equal(formatLocalDate(localDate(987, 3, 4)), '0987-03-04');
    for (const bad of ['2026-9-27', '2026-09-27T00:00', ' 2026-09-27', '2026/09/27', '2026-02-30', '']) {
      assert.throws(() => parseLocalDate(bad), isInvalidDate, bad);
    }
  });
});

describe('LocalDate day arithmetic (decision G: whole local calendar days)', () => {
  it('maps known dates to known day numbers', () => {
    assert.equal(toDayNumber(localDate(1970, 1, 1)), 0);
    assert.equal(toDayNumber(localDate(1970, 1, 2)), 1);
    assert.equal(toDayNumber(localDate(1969, 12, 31)), -1);
    assert.equal(toDayNumber(localDate(2000, 3, 1)), 11017);
    assert.equal(toDayNumber(localDate(2026, 9, 27)), 20723);
  });

  it('same local day is exactly 0 days apart', () => {
    const d = localDate(2026, 9, 27);
    assert.equal(daysBetween(d, localDate(2026, 9, 27)), 0);
    assert.equal(isSameLocalDay(d, localDate(2026, 9, 27)), true);
    assert.equal(isSameLocalDay(d, localDate(2026, 9, 28)), false);
  });

  it('crosses month, year and leap-day boundaries correctly', () => {
    assert.deepEqual(addDays(localDate(2024, 2, 28), 1), localDate(2024, 2, 29));
    assert.deepEqual(addDays(localDate(2026, 2, 28), 1), localDate(2026, 3, 1));
    assert.deepEqual(addDays(localDate(2026, 12, 31), 1), localDate(2027, 1, 1));
    assert.equal(daysBetween(localDate(2026, 1, 1), localDate(2027, 1, 1)), 365);
    assert.equal(daysBetween(localDate(2024, 1, 1), localDate(2025, 1, 1)), 366);
    assert.equal(daysBetween(localDate(2026, 9, 27), localDate(2026, 10, 18)), 21);
  });

  it('rejects non-integer day offsets and results outside the supported range', () => {
    assert.throws(() => addDays(localDate(2026, 9, 27), 1.5), isInvalidDate);
    assert.throws(() => addDays(localDate(9999, 12, 31), 1), isInvalidDate);
    assert.throws(() => fromDayNumber(0.5), isInvalidDate);
  });

  it('property: day-number round-trip is the identity', () => {
    fc.assert(
      fc.property(anyLocalDate, (d) => {
        assert.deepEqual(fromDayNumber(toDayNumber(d)), d);
      }),
      PROPERTY_RUN,
    );
  });

  it('property: agrees with an independent proleptic Gregorian oracle (Date.UTC, test-only)', () => {
    const MS_PER_DAY = 86_400_000;
    fc.assert(
      fc.property(fc.integer({ min: toDayNumber(localDate(1, 1, 1)), max: MAX_DAY }), (n) => {
        const d = fromDayNumber(n);
        const oracle = new Date(n * MS_PER_DAY);
        assert.deepEqual(
          [d.year, d.month, d.day],
          [oracle.getUTCFullYear(), oracle.getUTCMonth() + 1, oracle.getUTCDate()],
        );
      }),
      PROPERTY_RUN,
    );
  });

  it('property: addDays and daysBetween are inverse', () => {
    fc.assert(
      fc.property(anyLocalDate, fc.integer({ min: -5000, max: 5000 }), (d, k) => {
        const n = toDayNumber(d) + k;
        fc.pre(n >= MIN_DAY && n <= MAX_DAY);
        assert.equal(daysBetween(d, addDays(d, k)), k);
      }),
      PROPERTY_RUN,
    );
  });

  it('property: daysBetween is antisymmetric and consistent with ordering', () => {
    fc.assert(
      fc.property(anyLocalDate, anyLocalDate, (a, b) => {
        assert.equal(daysBetween(a, b), -daysBetween(b, a));
        assert.equal(compareLocalDates(a, b), Math.sign(daysBetween(b, a)));
      }),
      PROPERTY_RUN,
    );
  });

  it('property: arithmetic is deterministic (identical inputs, identical outputs)', () => {
    fc.assert(
      fc.property(anyLocalDate, fc.integer({ min: 0, max: 400 }), (d: LocalDate, k) => {
        fc.pre(toDayNumber(d) + k <= MAX_DAY);
        assert.deepEqual(addDays(d, k), addDays(d, k));
        assert.equal(formatLocalDate(addDays(d, k)), formatLocalDate(addDays(d, k)));
      }),
      PROPERTY_RUN,
    );
  });
});
