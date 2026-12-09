import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChapterReadinessView, ProgressChapter, ProgressUnit } from '@mars/contracts';
import { attemptText, levelLabel, overallText, startedText, subjectSummary, unitStatusLabel } from './progress.ts';

const unit = (over: Partial<ProgressUnit>): ProgressUnit => ({ learningUnitId: 'u', title: 'U', status: 'in_review', masteryLevel: 2, nextDueOn: '2026-10-10', ...over });
const TODAY = '2026-10-05';

const assessed: ChapterReadinessView = {
  chapterId: 'c',
  title: 'Algorithms',
  readiness: 0.62,
  coverage: 0.4,
  mainWeakness: 'Hashing',
  assessed: true,
  components: { retention: 0.5, mastery: 0.25, accuracy: 0.8, pyq: null, examLevel: 'not_answered' },
};
const chapter = (over: Partial<ProgressChapter>): ProgressChapter => ({ chapterId: 'c', title: 'Algorithms', readiness: assessed, started: true, topics: [], ...over });

describe('RDY-03 unit status labels', () => {
  it('Q-39 / not started / EXIT-01 labels', () => {
    assert.equal(unitStatusLabel(unit({ status: 'coming_soon', masteryLevel: null, nextDueOn: null }), TODAY), 'Questions coming soon');
    assert.equal(unitStatusLabel(unit({ status: 'not_started', masteryLevel: null, nextDueOn: null }), TODAY), 'Not started');
    assert.equal(unitStatusLabel(unit({ status: 'locked_in', masteryLevel: null, nextDueOn: null }), TODAY), 'Locked in');
  });
  it('in review shows "Level N" and the next review date', () => {
    for (const n of [1, 2, 3, 4]) assert.equal(levelLabel(n), `Level ${n}`);
    assert.equal(unitStatusLabel(unit({ masteryLevel: 3 }), TODAY), 'Level 3 · next review Sat 10 Oct');
    assert.equal(unitStatusLabel(unit({ masteryLevel: 0 }), TODAY), 'Not yet demonstrated · next review Sat 10 Oct');
  });
  it('a review due today or earlier shows "due now", not a date', () => {
    assert.equal(unitStatusLabel(unit({ masteryLevel: 2, nextDueOn: TODAY }), TODAY), 'Level 2 · due now');
    assert.equal(unitStatusLabel(unit({ masteryLevel: 1, nextDueOn: '2026-09-30' }), TODAY), 'Level 1 · due now');
    assert.equal(unitStatusLabel(unit({ masteryLevel: 1, nextDueOn: '2026-10-06' }), TODAY), 'Level 1 · next review Tue 6 Oct');
  });
});

describe('RDY-03, DASH-01 subject summary', () => {
  it('an assessed chapter shows readiness, coverage, weakness and the Q-36/Q-46 component labels', () => {
    const s = subjectSummary(chapter({}));
    assert.deepEqual([s.readiness, s.coverage, s.mainWeakness], ['62%', '40%', 'Hashing']);
    assert.ok(s.components.includes('PYQ Performance No PYQs yet'));
    assert.ok(s.components.includes('Exam-level performance No exam-level questions answered yet'));
  });
  it('an unassessed chapter shows "Not yet assessed", never 0%', () => {
    for (const readiness of [null, { ...assessed, assessed: false, components: null }]) {
      const s = subjectSummary(chapter({ readiness }));
      assert.deepEqual([s.readiness, s.coverage, s.mainWeakness, s.components.length], ['Not yet assessed', '—', '—', 0]);
    }
  });
  it('a missing weakness is a dash', () => {
    assert.equal(subjectSummary(chapter({ readiness: { ...assessed, mainWeakness: null } })).mainWeakness, '—');
  });
  it('counts started subjects from the server flag', () => {
    assert.equal(startedText([chapter({}), chapter({ started: false }), chapter({})]), '2 of 3 subjects started');
    assert.equal(startedText([]), '0 of 0 subjects started');
  });
});

describe('DASH-01 header', () => {
  it('days until the attempt; a passed date shows only the notice (D-11 undecided)', () => {
    assert.equal(attemptText(129), '129 days until your attempt');
    assert.equal(attemptText(1), '1 day until your attempt');
    assert.equal(attemptText(0), 'Attempt is today');
    assert.equal(attemptText(-1), 'Attempt date has passed');
    assert.equal(attemptText(-40), 'Attempt date has passed');
  });
  it('overall readiness or "Not yet assessed"', () => {
    assert.equal(overallText({ status: 'not_yet_assessed' }), 'Not yet assessed');
    assert.equal(overallText({ status: 'assessed', overall: 0.456 }), '46%');
  });
});
