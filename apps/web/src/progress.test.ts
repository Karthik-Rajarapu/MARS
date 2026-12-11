import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChapterReadinessView, ProgressChapter, ProgressUnit } from '@mars/contracts';
import { attemptText, componentBars, isDueNow, levelLabel, overallText, splitByStarted, startedText, subjectSummary, topicCountText, topicCounts, unitStatusLabel } from './progress.ts';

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

describe('RDY-03 drill-down counts and bars', () => {
  const topic = (...statuses: ProgressUnit['status'][]) => ({ units: statuses.map((status) => unit({ status })) });

  it('RDY-03: counts a topic’s units by the server status', () => {
    assert.deepEqual(topicCounts(topic('locked_in', 'locked_in', 'in_review', 'not_started', 'coming_soon')), { total: 5, lockedIn: 2, inReview: 1, notStarted: 1, comingSoon: 1 });
  });

  it('RDY-03: the count line names locked-in and in-review units, or says not started', () => {
    assert.equal(topicCountText(topic('locked_in', 'locked_in', 'locked_in', 'in_review')), '4 units · 3 locked in · 1 in review');
    assert.equal(topicCountText(topic('in_review')), '1 unit · 1 in review');
    assert.equal(topicCountText(topic('not_started', 'coming_soon', 'not_started', 'not_started', 'not_started')), '5 units · not started');
  });

  it('RDY-03: started and not-started chapters follow the server flag only', () => {
    const a = chapter({ chapterId: 'a' });
    const b = chapter({ chapterId: 'b', started: false, readiness: null });
    const c = chapter({ chapterId: 'c', started: true, readiness: null });
    const split = splitByStarted([a, b, c]);
    assert.deepEqual(split.started.map((x) => x.chapterId), ['a', 'c']);
    assert.deepEqual(split.notStarted.map((x) => x.chapterId), ['b']);
  });

  it('RDY-03, Q-36, Q-46: a bar only for numeric components; text values have none, never 0%', () => {
    const bars = componentBars(chapter({}));
    assert.deepEqual(
      bars.map((b) => [b.label, b.value, b.fraction]),
      [
        ['Retention', '50%', 0.5],
        ['Mastery', '25%', 0.25],
        ['Quiz accuracy', '80%', 0.8],
        ['PYQ Performance', 'No PYQs yet', null],
        ['Exam-level performance', 'No exam-level questions answered yet', null],
      ],
    );
    assert.deepEqual(componentBars(chapter({ readiness: null })), []);
    assert.deepEqual(componentBars(chapter({ readiness: { ...assessed, assessed: false, components: null } })), []);
  });

  it('a review is due now only when in review and dated today or earlier', () => {
    assert.equal(isDueNow(unit({ nextDueOn: TODAY }), TODAY), true);
    assert.equal(isDueNow(unit({ nextDueOn: '2026-10-06' }), TODAY), false);
    assert.equal(isDueNow(unit({ status: 'locked_in', nextDueOn: TODAY }), TODAY), false);
  });
});
