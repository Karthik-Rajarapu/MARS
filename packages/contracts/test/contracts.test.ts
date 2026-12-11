/** Request bodies are closed and bounded: unknown fields (e.g. a client-claimed `correct`) are rejected. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Check } from 'typebox/value';
import { LogLearningBody, LogSuggestBody, LogSuggestResponse, SubmitQuizBody, StartJourneyBody } from '../src/index.ts';

describe('HTTP contracts', () => {
  it('Q-41: LogSuggestBody takes 1 to 500 characters of text and nothing else', () => {
    assert.ok(Check(LogSuggestBody, { text: 'dijkstra' }));
    assert.equal(Check(LogSuggestBody, { text: '' }), false);
    assert.equal(Check(LogSuggestBody, { text: 'x'.repeat(501) }), false);
    assert.equal(Check(LogSuggestBody, { text: 'ok', extra: 1 }), false);
  });

  it('Q-41: LogSuggestResponse requires a known source', () => {
    assert.ok(Check(LogSuggestResponse, { source: 'keywords', suggestions: [] }));
    assert.ok(Check(LogSuggestResponse, { source: 'gemini', suggestions: [] }));
    assert.equal(Check(LogSuggestResponse, { suggestions: [] }), false);
    assert.equal(Check(LogSuggestResponse, { source: 'other', suggestions: [] }), false);
  });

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

  it('Q-48: LogLearningBody accepts a log without description or source, but not empty ones', () => {
    const minimal = { topicIds: ['t'], learningUnitIds: ['lu'], perceivedDifficulty: 'medium', depth: 'working' };
    assert.ok(Check(LogLearningBody, minimal));
    assert.ok(Check(LogLearningBody, { ...minimal, whatLearned: 'x' }));
    assert.ok(Check(LogLearningBody, { ...minimal, source: 'book' }));
    assert.equal(Check(LogLearningBody, { ...minimal, whatLearned: '' }), false);
    assert.equal(Check(LogLearningBody, { ...minimal, source: '' }), false);
    assert.equal(Check(LogLearningBody, { topicIds: ['t'], learningUnitIds: ['lu'], depth: 'working' }), false, 'perceived difficulty stays required');
    assert.equal(Check(LogLearningBody, { topicIds: ['t'], learningUnitIds: ['lu'], perceivedDifficulty: 'medium' }), false, 'depth stays required');
  });

  it('StartJourneyBody requires a local date', () => {
    assert.ok(Check(StartJourneyBody, { examId: 'gate-cse', attemptOn: '2027-02-07' }));
    assert.equal(Check(StartJourneyBody, { examId: 'gate-cse', attemptOn: '07/02/2027' }), false);
  });
});
