import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChapterReadinessView } from '@mars/contracts';
import { chapterDisplay, COMPONENTS, NOT_YET_ASSESSED } from './readiness.ts';

const NUMBER = /\d|%/;

const unassessed: ChapterReadinessView = { chapterId: 'cn', title: 'Computer Networks', readiness: 0, coverage: 0, mainWeakness: null, assessed: false, components: null };
const assessed: ChapterReadinessView = {
  chapterId: 'alg',
  title: 'Algorithms',
  readiness: 0.1234,
  coverage: 0.25,
  mainWeakness: 'Searching, sorting and hashing',
  assessed: true,
  components: { retention: 0.333, mastery: 0.5, accuracy: 1, pyq: null, examLevel: null },
};

describe('chapter readiness display (RDY-03, DESIGN §2/§4, Q-36)', () => {
  it('an unassessed chapter shows "Not yet assessed" and no number, not 0% (D-04 §3.5, DESIGN §4)', () => {
    const view = chapterDisplay(unassessed);
    assert.deepEqual(view, { assessed: false, text: NOT_YET_ASSESSED });
    assert.doesNotMatch(JSON.stringify(view), NUMBER);
  });

  it('follows the server flag, not coverage: assessed false shows no number even with a non-zero value (RDY-03)', () => {
    assert.equal(chapterDisplay({ ...unassessed, coverage: 0.5, readiness: 0.2 }).assessed, false);
  });

  it('an assessed chapter shows its five components in the spec order (RDY-03, DESIGN §2)', () => {
    const view = chapterDisplay(assessed);
    assert.ok(view.assessed);
    assert.equal(view.readiness, '12%');
    assert.equal(view.coverage, '25%');
    assert.deepEqual(
      view.components.map((c) => c.label),
      ['Retention', 'Mastery', 'Quiz accuracy', 'PYQ Performance', 'Exam-level performance'],
    );
    assert.deepEqual(view.components.slice(0, 3).map((c) => c.value), ['33%', '50%', '100%']);
  });

  it('a null component shows its label and no number, never 0% (Q-36, DESIGN §3)', () => {
    const view = chapterDisplay(assessed);
    assert.ok(view.assessed);
    const byLabel = new Map(view.components.map((c) => [c.label, c.value]));
    assert.equal(byLabel.get('PYQ Performance'), 'No PYQs yet');
    assert.equal(byLabel.get('Exam-level performance'), 'No exam-level questions yet');
    for (const { key, label } of COMPONENTS) {
      const value = chapterDisplay({ ...assessed, components: { ...assessed.components!, [key]: null } });
      assert.ok(value.assessed);
      assert.doesNotMatch(value.components.find((c) => c.label === label)!.value, NUMBER, label);
    }
  });

  it('"not_answered" shows its own label and no number, distinct from the no-content label (Q-46, Q-36)', () => {
    const view = chapterDisplay({ ...assessed, components: { ...assessed.components!, pyq: 'not_answered', examLevel: 'not_answered' } });
    assert.ok(view.assessed);
    const byLabel = new Map(view.components.map((c) => [c.label, c.value]));
    assert.equal(byLabel.get('PYQ Performance'), 'No PYQs answered yet');
    assert.equal(byLabel.get('Exam-level performance'), 'No exam-level questions answered yet');
    assert.doesNotMatch(`${byLabel.get('PYQ Performance')}${byLabel.get('Exam-level performance')}`, NUMBER);
    const none = chapterDisplay(assessed);
    assert.ok(none.assessed);
    assert.equal(none.components.find((c) => c.label === 'PYQ Performance')!.value, 'No PYQs yet');
  });

  it('once answered, the component is a percentage (Q-46)', () => {
    const view = chapterDisplay({ ...assessed, components: { ...assessed.components!, pyq: 0.5, examLevel: 0 } });
    assert.ok(view.assessed);
    assert.deepEqual(view.components.slice(3).map((c) => c.value), ['50%', '0%']);
  });

  it('a real 0 is still shown as 0%: only missing content has no number (D-04 §3.3)', () => {
    const view = chapterDisplay({ ...assessed, components: { ...assessed.components!, pyq: 0 } });
    assert.ok(view.assessed);
    assert.equal(view.components.find((c) => c.label === 'PYQ Performance')!.value, '0%');
  });
});
