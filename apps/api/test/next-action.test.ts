/**
 * The dashboard's next action (DASH-01, DEBT-01, DEBT-04/05; DESIGN_PRINCIPLES §1, §4, §5). Pure tests.
 * One table row per reachable state. Unreachable combinations are excluded by these invariants:
 * - no units ⇒ nothing required, no debt, no lock (debt items come only from required days);
 * - nothing required today ⇒ no primary quiz submitted today (a primary quiz is built only for a required day);
 * - resolved ⇒ a primary quiz was submitted today, and not locked (resolving releases the lock, DEBT-05);
 * - open and submitted ⇒ that primary scored below 35% (a qualifying one on its own day always resolves);
 * - locked ⇒ debt ≥ DEBT_LOCK_THRESHOLD (DEBT-04, enforced by the core).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalDate } from '@mars/core';
import { deriveNextAction, firstReviewAfter, reviewOutlook, type NextActionInput } from '../src/services/next-action.ts';

const LOCK = 3;
const NEXT = parseLocalDate('2026-10-05');

interface Row {
  readonly row: number;
  readonly input: Omit<NextActionInput, 'lockThreshold'>;
  readonly kind: string;
  readonly includes: readonly string[];
  readonly excludes: readonly string[];
}

const NOT_CLEARED = "isn't cleared yet";
const UP_TO_DATE = "You're up to date";
const PROTECTS = "This protects what you've already learned.";
const PAUSE_WARNING = 'new learning logs pause';
const REMEDY = 'Clearing one today keeps you below that.';

const rows: readonly Row[] = [
  // required, submitted, debt, locked, units
  { row: 1, input: { requiredToday: 'none', primarySubmitted: false, debtOutstanding: 0, locked: false, hasUnits: false, nextReviewOn: null, carriedForward: 0 }, kind: 'log_learning', includes: ['Log what you learned today.'], excludes: [NOT_CLEARED] },
  { row: 2, input: { requiredToday: 'none', primarySubmitted: false, debtOutstanding: 0, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'log_learning', includes: [UP_TO_DATE], excludes: [NOT_CLEARED] },
  { row: 3, input: { requiredToday: 'none', primarySubmitted: false, debtOutstanding: 2, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'clear_debt', includes: ['2 backlog quizzes are waiting.'], excludes: [NOT_CLEARED, PAUSE_WARNING, UP_TO_DATE] },
  { row: 4, input: { requiredToday: 'none', primarySubmitted: false, debtOutstanding: 3, locked: true, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'clear_debt', includes: ['New learning logs are paused: 3 quizzes are waiting.', PROTECTS], excludes: [NOT_CLEARED, UP_TO_DATE] },
  { row: 5, input: { requiredToday: 'open', primarySubmitted: false, debtOutstanding: 0, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'take_primary_quiz', includes: ["Today's review quiz is ready."], excludes: [NOT_CLEARED, UP_TO_DATE] },
  { row: 6, input: { requiredToday: 'open', primarySubmitted: false, debtOutstanding: 1, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'take_primary_quiz', includes: ["Today's review quiz is ready."], excludes: [NOT_CLEARED, UP_TO_DATE] },
  { row: 7, input: { requiredToday: 'open', primarySubmitted: false, debtOutstanding: 3, locked: true, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'take_primary_quiz', includes: ['A qualifying score (35%) also unlocks logging.'], excludes: [NOT_CLEARED, UP_TO_DATE] },
  // Rows 8–10: today's primary quiz scored below 35% (DEBT-01: it becomes a debt item at midnight).
  { row: 8, input: { requiredToday: 'open', primarySubmitted: true, debtOutstanding: 0, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'required_not_cleared', includes: [NOT_CLEARED, 'joins your backlog at midnight'], excludes: [UP_TO_DATE, PAUSE_WARNING] },
  { row: 9, input: { requiredToday: 'open', primarySubmitted: true, debtOutstanding: 2, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'clear_debt', includes: [NOT_CLEARED, 'At midnight, if 3 or more quizzes are waiting, new learning logs pause.', REMEDY, '2 backlog quizzes are waiting.'], excludes: [UP_TO_DATE] },
  { row: 10, input: { requiredToday: 'open', primarySubmitted: true, debtOutstanding: 3, locked: true, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'clear_debt', includes: [NOT_CLEARED, 'New learning logs are paused: 3 quizzes are waiting.', PROTECTS], excludes: [UP_TO_DATE, PAUSE_WARNING] },
  { row: 11, input: { requiredToday: 'resolved', primarySubmitted: true, debtOutstanding: 0, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'log_learning', includes: [UP_TO_DATE], excludes: [NOT_CLEARED] },
  { row: 12, input: { requiredToday: 'resolved', primarySubmitted: true, debtOutstanding: 1, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0 }, kind: 'clear_debt', includes: ['1 backlog quiz is waiting.'], excludes: [NOT_CLEARED, PAUSE_WARNING, UP_TO_DATE] },
];

describe('dashboard next action: one row per reachable state (DASH-01, DEBT-01, DESIGN §4/§5)', () => {
  for (const r of rows) {
    it(`row ${r.row}: ${r.kind}`, () => {
      const action = deriveNextAction({ ...r.input, lockThreshold: LOCK });
      assert.equal(action.kind, r.kind);
      for (const text of r.includes) assert.ok(action.message.includes(text), `row ${r.row} should say "${text}": ${action.message}`);
      for (const text of r.excludes) assert.ok(!action.message.includes(text), `row ${r.row} must not say "${text}": ${action.message}`);
    });
  }

  it('never puts a date in the message (the web renders nextReviewOn)', () => {
    for (const r of rows) assert.doesNotMatch(deriveNextAction({ ...r.input, lockThreshold: LOCK }).message, /\d{4}-\d{2}-\d{2}/, `row ${r.row}`);
  });
});

describe('row 9: the midnight lock rule follows DEBT_LOCK_THRESHOLD and never predicts (DEBT-04, DEBT-05)', () => {
  const row9 = (debtOutstanding: number, lockThreshold: number) =>
    deriveNextAction({ requiredToday: 'open', primarySubmitted: true, debtOutstanding, locked: false, hasUnits: true, nextReviewOn: NEXT, carriedForward: 0, lockThreshold }).message;
  const rule = (threshold: number) => `At midnight, if ${threshold} or more quizzes are waiting, new learning logs pause.`;

  it('states no rule while the item added at midnight stays below the threshold', () => {
    assert.ok(!row9(1, LOCK).includes(PAUSE_WARNING), 'debt 1 + 1 < 3');
    assert.ok(!row9(1, LOCK).includes(REMEDY));
  });

  it('states the rule and the remedy when clearing one really keeps the backlog below the threshold', () => {
    assert.ok(row9(2, LOCK).includes(rule(LOCK)), 'debt 2 + 1 = 3');
    assert.ok(row9(2, LOCK).includes(REMEDY), 'clearing one today: 1 + 1 = 2 < 3');
  });

  it('states the rule without the remedy when clearing one cannot avoid the lock', () => {
    // Unlocked at ≥ 3 after a resolving quiz: the next increment re-engages the lock even if one is cleared (DEBT-05).
    assert.ok(row9(3, LOCK).includes(rule(LOCK)), 'debt 3 + 1 > 3');
    assert.ok(!row9(3, LOCK).includes(REMEDY), 'clearing one today: 2 + 1 = 3, still locks');
  });

  it('reads the threshold from its input, not a constant', () => {
    assert.ok(!row9(2, 5).includes(PAUSE_WARNING), '2 + 1 < 5');
    assert.ok(row9(4, 5).includes(rule(5)) && row9(4, 5).includes(REMEDY), '4 + 1 = 5');
    assert.ok(row9(5, 5).includes(rule(5)) && !row9(5, 5).includes(REMEDY), '5 + 1 > 5');
    assert.ok(!row9(4, 5).includes(rule(LOCK)));
  });
});

describe('firstReviewAfter: the first review strictly after today (DEBT-02, SCH-03)', () => {
  const today = parseLocalDate('2026-10-10');
  const dates = (...xs: string[]) => xs.map(parseLocalDate);

  it('is null for an empty list', () => {
    assert.equal(firstReviewAfter([], today), null);
  });

  it('is null when every date is today or earlier (carried-forward units are not a next review)', () => {
    assert.equal(firstReviewAfter(dates('2026-10-10', '2026-10-08', '2026-09-30'), today), null);
  });

  it('ignores today and past dates and returns the earliest future date from an unsorted list', () => {
    assert.equal(firstReviewAfter(dates('2026-10-20', '2026-10-10', '2026-10-03', '2026-10-12'), today), '2026-10-12');
  });

  it('excludes exactly today', () => {
    assert.equal(firstReviewAfter(dates('2026-10-10'), today), null);
    assert.equal(firstReviewAfter(dates('2026-10-10', '2026-10-11'), today), '2026-10-11');
  });
});

describe('Q-51 DEBT-02: units carried forward after a resolved review make tomorrow the next review', () => {
  const today = parseLocalDate('2026-10-10');
  const dates = (...xs: string[]) => xs.map(parseLocalDate);
  const resolved = (outlook: ReturnType<typeof reviewOutlook>) =>
    deriveNextAction({ requiredToday: 'resolved', primarySubmitted: true, debtOutstanding: 0, locked: false, hasUnits: true, ...outlook, lockThreshold: LOCK });

  it('Q-51 carried: the next review is tomorrow and the message counts the carried units, never "up to date"', () => {
    const outlook = reviewOutlook(dates('2026-10-09', '2026-10-10', '2026-10-10', '2026-10-13'), today, true);
    assert.deepEqual(outlook, { carriedForward: 3, nextReviewOn: '2026-10-11' });
    const action = resolved(outlook);
    assert.equal(action.kind, 'log_learning');
    assert.equal(action.message, "Today's review is done. 3 topics didn't fit and are first in line tomorrow.");
    assert.equal(resolved(reviewOutlook(dates('2026-10-10', '2026-10-13'), today, true)).message, "Today's review is done. 1 topic didn't fit and is first in line tomorrow.");
  });

  it('Q-51 not carried: the first future review and the existing "up to date" message', () => {
    const outlook = reviewOutlook(dates('2026-10-13', '2026-10-12'), today, true);
    assert.deepEqual(outlook, { carriedForward: 0, nextReviewOn: '2026-10-12' });
    assert.equal(resolved(outlook).message, "You're up to date until your next review.");
  });

  it('Q-51: before the review is resolved nothing counts as carried (the due units are today\'s quiz)', () => {
    assert.deepEqual(reviewOutlook(dates('2026-10-10', '2026-10-13'), today, false), { carriedForward: 0, nextReviewOn: '2026-10-13' });
  });
});
