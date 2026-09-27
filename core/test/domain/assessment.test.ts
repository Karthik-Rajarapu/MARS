import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainValidationError, debtItemId, questionId, quizId, requiredAssessmentId } from '../../src/index.js';
import type { IssuedFor, QuizKind } from '../../src/index.js';
import { aQuiz, anAttempt } from '../support/builders.js';

const failsWith = (code: string) => (error: unknown) => error instanceof DomainValidationError && error.code === code;

const REQUIRED: IssuedFor = { type: 'required_assessment', id: requiredAssessmentId('ra-1') };
const DEBT: IssuedFor = { type: 'debt_item', id: debtItemId('debt-1') };

describe('Quiz', () => {
  it('rejects an empty or duplicated question list', () => {
    assert.throws(() => aQuiz({ questionIds: [] }), failsWith('INVALID_QUIZ'));
    assert.throws(() => aQuiz({ questionIds: [questionId('q'), questionId('q')] }), failsWith('INVALID_QUIZ'));
  });

  // A-15 / DEBT-03: each quiz states what it was issued for; Q-13: only these kinds can resolve targets.
  const allowed: Record<QuizKind, ReadonlyArray<IssuedFor | null>> = {
    primary_recommended: [REQUIRED, null],
    primary_topic_focus: [REQUIRED, null],
    retry: [REQUIRED, DEBT, null],
    debt_clearing: [DEBT],
    extension: [null],
    baseline: [null],
    post_log: [null],
    manual_revision: [null],
  };
  const candidates: ReadonlyArray<IssuedFor | null> = [REQUIRED, DEBT, null];

  for (const [kind, permitted] of Object.entries(allowed) as Array<[QuizKind, ReadonlyArray<IssuedFor | null>]>) {
    it(`${kind}: accepts exactly its permitted debt targets`, () => {
      for (const issuedFor of candidates) {
        const build = () => aQuiz({ id: quizId(`quiz-${kind}`), kind, issuedFor });
        if (permitted.includes(issuedFor)) assert.doesNotThrow(build);
        else assert.throws(build, failsWith('INVALID_QUIZ'), `${kind} issued for ${issuedFor?.type ?? 'nothing'}`);
      }
    });
  }
});

describe('QuizAttempt and QuizResponse', () => {
  const quiz = aQuiz();

  it('accepts a submitted attempt that answers every question once', () => {
    const attempt = anAttempt(quiz);
    assert.equal(attempt.status, 'submitted');
    assert.ok(Object.isFrozen(attempt.responses));
  });

  it('accepts an abandoned attempt with some answered responses (decision E)', () => {
    const [q1, q2] = quiz.questionIds;
    assert.ok(q1 && q2);
    const attempt = anAttempt(quiz, {
      status: 'abandoned',
      responses: [
        { questionId: q1, outcome: 'incorrect', confidence: 0.75 },
        { questionId: q2, outcome: 'unanswered', confidence: null },
      ],
    });
    assert.equal(attempt.status, 'abandoned');
  });

  it('requires exactly one response per quiz question', () => {
    const [q1] = quiz.questionIds;
    assert.ok(q1);
    assert.throws(
      () => anAttempt(quiz, { responses: [{ questionId: q1, outcome: 'correct', confidence: null }] }),
      failsWith('INVALID_ATTEMPT'),
    );
    assert.throws(
      () =>
        anAttempt(quiz, {
          responses: [...quiz.questionIds, questionId('foreign')].map((id) => ({
            questionId: id,
            outcome: 'correct' as const,
            confidence: null,
          })),
        }),
      failsWith('INVALID_ATTEMPT'),
    );
  });

  it('requires the attempt to reference its quiz', () => {
    assert.throws(() => anAttempt(quiz, { quizId: quizId('other') }), failsWith('INVALID_ATTEMPT'));
  });

  it('rejects confidence outside [0, 1]', () => {
    for (const confidence of [-0.1, 1.1, Number.NaN]) {
      assert.throws(
        () =>
          anAttempt(quiz, {
            responses: quiz.questionIds.map((id) => ({ questionId: id, outcome: 'correct' as const, confidence })),
          }),
        failsWith('INVALID_ATTEMPT'),
      );
    }
  });
});
