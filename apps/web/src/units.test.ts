/** The dashboard's unit list (DASH-01, EXIT-02): exited units are left out, with the right empty text. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_LOCKED_IN, NOTHING_LOGGED, nextReviewLabel, nextReviewPoint, retentionSegmentOf, retentionSegments, unitsEmptyText, unitsInReview } from './units.ts';

const u = (id: string, status: 'active' | 'exited' | 'inactive') => ({ id, status });

describe('dashboard unit list (EXIT-02)', () => {
  it('leaves exited units out and keeps the others in order', () => {
    assert.deepEqual(unitsInReview([u('a', 'active'), u('b', 'exited'), u('c', 'inactive'), u('d', 'active')]).map((x) => x.id), ['a', 'c', 'd']);
  });

  it('says nothing is logged when there is no unit, and that everything is locked in when every unit exited', () => {
    assert.equal(unitsEmptyText([]), NOTHING_LOGGED);
    assert.equal(unitsEmptyText([u('a', 'exited'), u('b', 'exited')]), ALL_LOCKED_IN);
    assert.equal(ALL_LOCKED_IN, "Everything you've logged is locked in. Log new learning to start its reviews.");
    assert.equal(unitsEmptyText([u('a', 'exited'), u('b', 'active')]), null);
  });
});

describe('retention ring segments (DASH-01, from server facts only)', () => {
  const TODAY = '2026-12-23';
  const unit = (status: 'active' | 'exited' | 'inactive', nextDueOn: string | null, demonstratedRetention: number | null) => ({ status, nextDueOn, demonstratedRetention });

  it('an empty list has no segments and nothing mastered', () => {
    assert.deepEqual(retentionSegments([], TODAY), { retained: 0, due: 0, notQuizzed: 0, total: 0, mastered: 0 });
  });

  it('due today counts as Due, as does overdue; due tomorrow does not', () => {
    assert.equal(retentionSegmentOf({ nextDueOn: TODAY, demonstratedRetention: 0.9 }, TODAY), 'due');
    assert.equal(retentionSegmentOf({ nextDueOn: '2026-12-20', demonstratedRetention: null }, TODAY), 'due');
    assert.equal(retentionSegmentOf({ nextDueOn: '2026-12-24', demonstratedRetention: 0.9 }, TODAY), 'retained');
    assert.equal(retentionSegmentOf({ nextDueOn: '2026-12-24', demonstratedRetention: null }, TODAY), 'notQuizzed');
  });

  it('nextDueOn null is never due: quizzed is Retained, never quizzed is Not yet quizzed', () => {
    assert.equal(retentionSegmentOf({ nextDueOn: null, demonstratedRetention: 0.4 }, TODAY), 'retained');
    assert.equal(retentionSegmentOf({ nextDueOn: null, demonstratedRetention: null }, TODAY), 'notQuizzed');
  });

  it('a retention of 0 is still quizzed (Retained when not due), never treated as missing', () => {
    assert.equal(retentionSegmentOf({ nextDueOn: '2026-12-30', demonstratedRetention: 0 }, TODAY), 'retained');
  });

  it('EXIT-02: exited units stay out of the ring and are counted as mastered', () => {
    const s = retentionSegments(
      [unit('active', TODAY, 0.8), unit('active', '2026-12-26', 0.7), unit('inactive', null, null), unit('exited', null, 1), unit('exited', null, 0.9)],
      TODAY,
    );
    assert.deepEqual(s, { retained: 1, due: 1, notQuizzed: 1, total: 3, mastered: 2 });
  });
});

describe('hero next-review point (snap is visual only; the label is the server date)', () => {
  const TODAY = '2026-12-23';
  const unit = (anchorOn: string, nextDueOn: string | null, status: 'active' | 'exited' = 'active') => ({ status, anchorOn, nextDueOn });

  it('is null with nothing in review or no scheduled review', () => {
    assert.equal(nextReviewPoint([], TODAY, null), null);
    assert.equal(nextReviewPoint([unit('2026-12-01', null, 'exited')], TODAY, null), null);
    assert.equal(nextReviewPoint([unit('2026-12-22', '2026-12-24')], TODAY, null), null);
  });

  it('snaps nextDueOn − anchorOn of the soonest unit to the nearest checkpoint, and beyond 21 to 21', () => {
    assert.deepEqual(nextReviewPoint([unit('2026-12-23', '2026-12-24')], TODAY, '2026-12-24'), { day: 1, label: 'Next: tomorrow' });
    assert.equal(nextReviewPoint([unit('2026-12-20', '2026-12-26'), unit('2026-12-22', '2026-12-25')], TODAY, '2026-12-25')?.day, 3);
    assert.equal(nextReviewPoint([unit('2026-12-01', '2026-12-30')], TODAY, '2026-12-30')?.day, 21);
    assert.equal(nextReviewPoint([unit('2026-11-01', '2026-12-30')], TODAY, '2026-12-30')?.day, 21);
    assert.equal(nextReviewPoint([unit('2026-12-20', '2026-12-25')], TODAY, '2026-12-25')?.day, 3); // 5 days: 3 and 7 tie → earlier
  });

  it('labels come from nextReviewOn relative to today', () => {
    assert.equal(nextReviewLabel('2026-12-24', TODAY), 'Next: tomorrow');
    assert.equal(nextReviewLabel('2026-12-26', TODAY), 'Next: in 3 days');
    assert.equal(nextReviewLabel('2027-01-02', TODAY), 'Next: Sat 2 Jan');
  });
});
