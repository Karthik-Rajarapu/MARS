import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { InvalidInputError } from '../src/errors.ts';
import {
  addDays,
  daysBetween,
  fromDayNumber,
  minLocalDate,
  parseLocalDate,
  toDayNumber,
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
