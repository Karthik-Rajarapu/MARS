import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { masteryName, minutes, percent, shortDate } from './format.ts';

describe('display helpers', () => {
  it('percent rounds and shows a dash when there is no value (never a guessed 0%)', () => {
    assert.equal(percent(0.8234), '82%');
    assert.equal(percent(0), '0%');
    assert.equal(percent(null), '—');
  });

  it('shortDate never shifts the local date', () => {
    assert.equal(shortDate('2026-10-14'), 'Wed 14 Oct');
    assert.equal(shortDate(null), '—');
  });

  it('minutes and mastery names', () => {
    assert.equal(minutes(390), 'about 7 min');
    assert.equal(minutes(10), 'about 1 min');
    assert.equal(masteryName(0), 'Not yet demonstrated');
    assert.equal(masteryName(2), 'L2 Problem-based');
  });
});
