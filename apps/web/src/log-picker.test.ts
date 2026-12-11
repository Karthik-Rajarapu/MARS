/** Q-39 (D-25 §2, LOG-03): the log picker greys out units without L1 questions and never selects or submits them. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SyllabusView } from '@mars/contracts';
import { COMING_SOON, loggedOutcomeLine, pickerUnits, submittableUnitIds, toggleUnit } from './log-picker.ts';

const unit = (id: string, loggable: boolean) => ({ id, title: `Title ${id}`, description: `About ${id}`, loggable });

const SYLLABUS: SyllabusView = {
  syllabusVersionId: 'v',
  label: 'L',
  sourceNote: 'N',
  chapters: [
    {
      id: 'c1',
      title: 'C1',
      topics: [
        { id: 't1', title: 'T1', learningUnits: [unit('a', true), unit('soon', false)] },
        { id: 't2', title: 'T2', learningUnits: [unit('a', true), unit('b', true)] },
      ],
    },
  ],
};

describe('log picker (Q-39)', () => {
  it('Q-39: a non-loggable unit is shown, not selectable, with "questions coming soon"', () => {
    const units = pickerUnits(SYLLABUS, ['t1']);
    assert.deepEqual(units.map((u) => [u.id, u.selectable, u.note]), [
      ['a', true, null],
      ['soon', false, COMING_SOON],
    ]);
    assert.equal(COMING_SOON, 'questions coming soon');
  });

  it('LOG-03: units of the selected topics only, each once, in syllabus order', () => {
    assert.deepEqual(pickerUnits(SYLLABUS, ['t1', 't2']).map((u) => u.id), ['a', 'soon', 'b']);
    assert.deepEqual(pickerUnits(SYLLABUS, []), []);
    assert.deepEqual(pickerUnits(null, ['t1']), []);
  });

  it('Q-39: toggling a non-loggable unit leaves the selection unchanged; loggable units toggle', () => {
    const [a, soon] = pickerUnits(SYLLABUS, ['t1']);
    assert.deepEqual(toggleUnit([], soon!), []);
    assert.deepEqual(toggleUnit(['a'], soon!), ['a']);
    assert.deepEqual(toggleUnit([], a!), ['a']);
    assert.deepEqual(toggleUnit(['a'], a!), []);
  });

  it('Q-39: only selected, shown and loggable units are submitted', () => {
    const units = pickerUnits(SYLLABUS, ['t1']);
    assert.deepEqual(submittableUnitIds(['a', 'soon', 'b'], units), ['a'], 'b is not shown (t2 not selected), soon is not loggable');
  });
});

describe('log confirmation (F3, SCH-01, EXIT-02)', () => {
  it("words each outcome from the server's outcome and date", () => {
    assert.equal(loggedOutcomeLine({ outcome: 'cycle_started', nextDueOn: '2026-12-12' }), 'First review on Sat 12 Dec');
    assert.equal(loggedOutcomeLine({ outcome: 'relearn_logged', nextDueOn: '2026-12-14' }), 'Next review on Mon 14 Dec');
  });

  it('EXIT-02: re-logging an exited unit never claims a new review', () => {
    const line = loggedOutcomeLine({ outcome: 'recorded_only_exited', nextDueOn: null });
    assert.equal(line, "Already locked in; reviews don't restart");
    assert.doesNotMatch(line, /review on/);
  });
});
