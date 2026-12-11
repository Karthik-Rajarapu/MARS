import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FALLBACK_TIME_ZONE, attemptDateBounds, browserTimeZone, daysFrom, examDate, localToday, isOfficialPyqLabel, masteryName, minutes, percent, shortDate } from './format.ts';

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

  it('QS-02: only an official PYQ source label is recognised as a PYQ', () => {
    assert.equal(isOfficialPyqLabel('Official PYQ (GATE 2021)'), true);
    assert.equal(isOfficialPyqLabel('Exam-level practice question (not a PYQ)'), false);
    assert.equal(isOfficialPyqLabel('Trusted question bank (not a PYQ)'), false);
    assert.equal(isOfficialPyqLabel('Practice question (not a PYQ)'), false);
  });

  it('minutes and mastery names', () => {
    assert.equal(minutes(390), 'about 7 min');
    assert.equal(minutes(10), 'about 1 min');
    assert.equal(masteryName(0), 'Not yet demonstrated');
    assert.equal(masteryName(2), 'L2 Problem-based');
  });
});

describe('browserTimeZone (D-27 §2: captured automatically at registration)', () => {
  it('keeps a valid detected IANA zone', () => {
    assert.equal(browserTimeZone(() => 'Europe/Berlin'), 'Europe/Berlin');
  });

  it('falls back to Asia/Kolkata when detection is missing, invalid or throws', () => {
    assert.equal(FALLBACK_TIME_ZONE, 'Asia/Kolkata');
    assert.equal(browserTimeZone(() => undefined), 'Asia/Kolkata');
    assert.equal(browserTimeZone(() => ''), 'Asia/Kolkata');
    assert.equal(browserTimeZone(() => 'Not/AZone'), 'Asia/Kolkata');
    assert.equal(
      browserTimeZone(() => {
        throw new Error('no Intl');
      }),
      'Asia/Kolkata',
    );
  });
});

describe('Q-53: exam date display and attempt date bounds', () => {
  it('examDate adds the year only when it is not the current (demo-clock) year', () => {
    assert.equal(examDate('2027-02-07', '2026-12-23'), 'Sun 7 Feb 2027');
    assert.equal(examDate('2029-12-12', '2026-12-23'), 'Wed 12 Dec 2029');
    assert.equal(examDate('2026-12-30', '2026-12-23'), 'Wed 30 Dec');
  });

  it('attemptDateBounds: tomorrow to the same date three years on; 29 Feb → 28 Feb; year end rolls over', () => {
    assert.deepEqual(attemptDateBounds('2026-12-12'), { min: '2026-12-13', max: '2029-12-12' });
    assert.deepEqual(attemptDateBounds('2026-12-31'), { min: '2027-01-01', max: '2029-12-31' });
    assert.deepEqual(attemptDateBounds('2028-02-29'), { min: '2028-03-01', max: '2031-02-28' });
  });

  it('localToday and daysFrom', () => {
    assert.equal(localToday(new Date(2026, 11, 5, 23, 30)), '2026-12-05');
    assert.equal(daysFrom('2026-12-23', '2027-01-02'), 10);
    assert.equal(daysFrom('2026-12-23', '2026-12-20'), -3);
  });
});
