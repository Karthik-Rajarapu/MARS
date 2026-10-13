/** Request bodies are closed and bounded: unknown fields (e.g. a client-claimed `correct`) are rejected. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Check } from 'typebox/value';
import { LogLearningBody, SubmitQuizBody, StartJourneyBody } from '../src/index.ts';

describe('HTTP contracts', () => {
  it('SubmitQuizBody accepts answers and unanswered questions', () => {
    assert.ok(Check(SubmitQuizBody, { answers: [{ questionId: 'q1', selectedOption: 2 }, { questionId: 'q2', selectedOption: null }] }));
  });

  it('SubmitQuizBody rejects client-provided correctness or scores', () => {
    assert.equal(Check(SubmitQuizBody, { answers: [{ questionId: 'q1', selectedOption: 1, correct: true }] }), false);
    assert.equal(Check(SubmitQuizBody, { answers: [{ questionId: 'q1', selectedOption: 1 }], score: 1 }), false);
    assert.equal(Check(SubmitQuizBody, { answers: [] }), false);
  });

  it('LogLearningBody requires the LOG-01 fields and D-21 depth values', () => {
    const body = { topicIds: ['t'], learningUnitIds: ['lu'], whatLearned: 'x', source: 'book', perceivedDifficulty: 'medium', depth: 'working' };
    assert.ok(Check(LogLearningBody, body));
    assert.equal(Check(LogLearningBody, { ...body, depth: 'expert' }), false);
    assert.equal(Check(LogLearningBody, { ...body, learningUnitIds: [] }), false);
    assert.equal(Check(LogLearningBody, { ...body, timeSpentMinutes: 30 }), false);
  });

  it('StartJourneyBody requires a local date', () => {
    assert.ok(Check(StartJourneyBody, { examId: 'gate-cse', attemptOn: '2027-02-07' }));
    assert.equal(Check(StartJourneyBody, { examId: 'gate-cse', attemptOn: '07/02/2027' }), false);
  });
});
