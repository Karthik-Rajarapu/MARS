import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { InvalidInputError } from '../src/errors.ts';
import {
  addDays,
  assertLocalDate,
  daysBetween,
  fromDayNumber,
  minLocalDate,
  parseLocalDate,
  toDayNumber,
  type LocalDate,
} from '../src/time/local-date.ts';
import { PROPERTY_SEED } from './support.ts';

describe('local dates (decision G, D-22 integer calendar math)', () => {
  it('accepts valid ISO dates, including leap days', () => {
    assert.equal(parseLocalDate('2024-02-29'), '2024-02-29');
    assert.equal(parseLocalDate('2000-02-29'), '2000-02-29');
    assert.equal(parseLocalDate('0001-01-01'), '0001-01-01');
    assert.equal(parseLocalDate('9999-12-31'), '9999-12-31');
  });

  it('rejects malformed or impossible dates', () => {
    for (const bad of ['2026-02-29', '1900-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '0000-01-01', '2026-1-01', '2026-01-01T00:00', '']) {
      assert.throws(() => parseLocalDate(bad), InvalidInputError, bad);
    }
  });

  it('computes day numbers from the Unix epoch', () => {
    assert.equal(toDayNumber(parseLocalDate('1970-01-01')), 0);
    assert.equal(toDayNumber(parseLocalDate('1969-12-31')), -1);
    assert.equal(toDayNumber(parseLocalDate('2000-03-01')), 11017);
  });

  it('adds days across month, year and leap boundaries', () => {
    assert.equal(addDays(parseLocalDate('2024-02-28'), 1), '2024-02-29');
    assert.equal(addDays(parseLocalDate('2025-02-28'), 1), '2025-03-01');
    assert.equal(addDays(parseLocalDate('2026-12-31'), 1), '2027-01-01');
    assert.equal(addDays(parseLocalDate('2026-01-01'), -1), '2025-12-31');
    assert.equal(daysBetween(parseLocalDate('2026-01-01'), parseLocalDate('2026-01-22')), 21);
    assert.equal(minLocalDate(parseLocalDate('2026-03-01'), parseLocalDate('2026-02-28')), '2026-02-28');
  });

  it('rejects non-integer offsets and out-of-range results', () => {
    assert.throws(() => addDays(parseLocalDate('2026-01-01'), 0.5), InvalidInputError);
    assert.throws(() => addDays(parseLocalDate('9999-12-31'), 1), InvalidInputError);
    assert.throws(() => fromDayNumber(Number.NaN), InvalidInputError);
  });

  describe('runtime validation behind the compile-time brand (audit F3)', () => {
    // The LocalDate brand is erased at runtime: these values reach the core through casts or untyped callers.
    const forged = (value: unknown): LocalDate => value as LocalDate;
    const bad = ['2026-13-45', 'abc', '2026-02-30', '2025-02-29', '2026-04-31', '2026-00-01', '2026-01-00', '0000-12-31', '', '2026-1-1', ' 2026-01-01'];

    it('every calendar operation rejects malformed and impossible dates with InvalidInputError', () => {
      const ok = parseLocalDate('2026-01-01');
      for (const value of bad) {
        assert.throws(() => toDayNumber(forged(value)), InvalidInputError, `toDayNumber ${value}`);
        assert.throws(() => addDays(forged(value), 1), InvalidInputError, `addDays ${value}`);
        assert.throws(() => daysBetween(forged(value), ok), InvalidInputError, `daysBetween from ${value}`);
        assert.throws(() => daysBetween(ok, forged(value)), InvalidInputError, `daysBetween to ${value}`);
        assert.throws(() => minLocalDate(ok, forged(value)), InvalidInputError, `minLocalDate ${value}`);
        assert.throws(() => assertLocalDate(forged(value), 'x'), InvalidInputError, `assertLocalDate ${value}`);
      }
    });

    it('rejects non-string values instead of coercing them', () => {
      for (const value of [20260101, null, undefined, { toString: () => '2026-01-01' }]) {
        assert.throws(() => parseLocalDate(value as string), InvalidInputError);
        assert.throws(() => toDayNumber(forged(value)), InvalidInputError);
      }
    });

    it('never returns NaN for an invalid date (it throws before any arithmetic)', () => {
      for (const value of bad) {
        let result: number | undefined;
        try {
          result = toDayNumber(forged(value));
        } catch (error: unknown) {
          assert.ok(error instanceof InvalidInputError);
        }
        assert.equal(result, undefined);
      }
    });

    it('keeps valid dates, leap days and boundary dates working', () => {
      assert.equal(daysBetween(parseLocalDate('2024-02-28'), parseLocalDate('2024-03-01')), 2);
      assert.equal(daysBetween(parseLocalDate('2025-02-28'), parseLocalDate('2025-03-01')), 1);
      assert.equal(addDays(parseLocalDate('2000-02-28'), 1), '2000-02-29');
      assert.equal(addDays(parseLocalDate('2100-02-28'), 1), '2100-03-01');
      assert.equal(toDayNumber(parseLocalDate('0001-01-01')) < toDayNumber(parseLocalDate('9999-12-31')), true);
      assert.equal(addDays(parseLocalDate('0001-01-02'), -1), '0001-01-01');
      assert.throws(() => addDays(parseLocalDate('0001-01-01'), -1), InvalidInputError);
    });
  });

  it('property: day numbers match Date.UTC and round-trip (years 100–9999)', () => {
    const minDay = toDayNumber(parseLocalDate('0100-01-01'));
    const maxDay = toDayNumber(parseLocalDate('9999-12-31'));
    fc.assert(
      fc.property(fc.integer({ min: minDay, max: maxDay }), (n) => {
        const date = fromDayNumber(n);
        assert.equal(toDayNumber(date), n);
        assert.equal(parseLocalDate(date), date);
        const oracle = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;
        assert.equal(n, oracle);
      }),
      { seed: PROPERTY_SEED, numRuns: 2000 },
    );
  });
});
