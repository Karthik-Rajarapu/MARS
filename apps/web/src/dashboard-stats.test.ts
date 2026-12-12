import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { JourneyProgress, ProgressUnit } from '@mars/contracts';
import { ATTEMPT_PASSED_LABEL, lockedInCount, NOT_YET_ASSESSED_LABEL, statCards } from './dashboard-stats.ts';

let n = 0;
const unit = (status: ProgressUnit['status']): ProgressUnit => ({ learningUnitId: `u-${(n += 1)}`, title: 'U', status, masteryLevel: null, nextDueOn: null });
const progress = (days: number, ...statuses: ProgressUnit['status'][]): JourneyProgress => ({
  today: '2026-12-12',
  examName: 'GATE CSE',
  attemptOn: '2027-02-01',
  daysUntilAttempt: days,
  readiness: { status: 'not_yet_assessed' },
  chapters: [
    { chapterId: 'a', title: 'A', readiness: null, started: true, topics: [{ topicId: 't1', title: 'T1', units: statuses.slice(0, 2).map(unit) }] },
    { chapterId: 'b', title: 'B', readiness: null, started: true, topics: [{ topicId: 't2', title: 'T2', units: statuses.slice(2).map(unit) }] },
  ],
});

describe('dashboard stat row (Q-55: real values only)', () => {
  it('readiness: the overall percentage when assessed, linking to Progress', () => {
    const [ready] = statCards({ status: 'assessed', overall: 0.234, chapters: [], reasons: [] }, progress(30));
    assert.deepEqual([ready?.value, ready?.label, ready?.none, ready?.opensProgress], ['23%', 'READINESS', false, true]);
    assert.equal(ready?.ariaLabel, 'Readiness 23%. Opens Progress.');
  });

  it('readiness not yet assessed is "—" with NOT YET ASSESSED, never 0% (DESIGN §4)', () => {
    const [ready] = statCards({ status: 'not_yet_assessed' }, progress(30));
    assert.equal(ready?.value, '—');
    assert.equal(ready?.label, NOT_YET_ASSESSED_LABEL);
    assert.equal(ready?.none, true);
    assert.doesNotMatch(ready?.value ?? '', /%/);
  });

  it('topics locked in counts locked_in units across every chapter and topic (EXIT-01)', () => {
    const p = progress(30, 'locked_in', 'in_review', 'locked_in', 'not_started', 'coming_soon', 'locked_in');
    assert.equal(lockedInCount(p), 3);
    const [, locked] = statCards({ status: 'not_yet_assessed' }, p);
    assert.deepEqual([locked?.value, locked?.label, locked?.opensProgress], ['3', 'TOPICS LOCKED IN', true]);
  });

  it('a real zero is shown as 0', () => {
    const [, locked] = statCards({ status: 'not_yet_assessed' }, progress(30, 'in_review'));
    assert.equal(locked?.value, '0');
    assert.equal(locked?.none, false);
  });

  it('days to exam: the count, EXAM TODAY at 0, and "—" with the notice once passed (never negative); no link', () => {
    const days = (d: number) => statCards({ status: 'not_yet_assessed' }, progress(d))[2];
    assert.deepEqual([days(42)?.value, days(42)?.label, days(42)?.opensProgress], ['42', 'DAYS TO EXAM', false]);
    assert.deepEqual([days(1)?.value, days(1)?.label], ['1', 'DAY TO EXAM']);
    assert.deepEqual([days(0)?.value, days(0)?.label], ['0', 'EXAM TODAY']);
    assert.deepEqual([days(-3)?.value, days(-3)?.label, days(-3)?.none], ['—', ATTEMPT_PASSED_LABEL, true]);
  });

  it('while progress is loading (or failed), locked-in and days are "—", not 0', () => {
    const [, locked, days] = statCards({ status: 'not_yet_assessed' }, null);
    assert.deepEqual([locked?.value, locked?.none, days?.value, days?.none], ['—', true, '—', true]);
  });
});
