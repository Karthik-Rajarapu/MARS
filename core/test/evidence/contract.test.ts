// Type-level contract for the evidence foundation. The extraction algorithm is a
// later milestone; these tests pin down the shapes it must produce.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { attemptId, debtItemId, learningUnitId, localDate, questionId, quizId, syllabusTopicId } from '../../src/index.js';
import type { AssessmentEvidence, EvidenceProvenance, ResponseEvidence } from '../../src/index.js';

const response: ResponseEvidence = {
  questionId: questionId('q-1'),
  correct: false,
  confidence: 0.75,
  level: 4,
  sourceType: 'trusted_database',
  examEquivalent: true,
  difficulty: null,
  firstResponse: true,
  baseline: false,
};

describe('evidence foundation types', () => {
  it('carries answered responses of an abandoned attempt, with an explicit debt target (decision E, A-15)', () => {
    const provenance: EvidenceProvenance = {
      attemptId: attemptId('a-1'),
      quizId: quizId('quiz-1'),
      quizKind: 'debt_clearing',
      date: localDate(2026, 9, 27),
      attemptStatus: 'abandoned',
      issuedFor: { type: 'debt_item', id: debtItemId('debt-1') },
    };
    const evidence: AssessmentEvidence = {
      provenance,
      responses: [response],
      byLearningUnit: [{ learningUnitId: learningUnitId('lu-1'), responses: [{ ...response, unitMultiplicity: 1 }] }],
      byTopic: [{ topicId: syllabusTopicId('topic-1'), responses: [response] }],
    };
    assert.equal(evidence.provenance.attemptStatus, 'abandoned');
    assert.equal(evidence.byLearningUnit[0]?.responses[0]?.firstResponse, true);
  });

  it('distinguishes baseline evidence, first responses and quiz kinds in the type system', () => {
    const repeated: ResponseEvidence = { ...response, firstResponse: false, baseline: true };
    assert.equal(repeated.baseline, true);
    // @ts-expect-error an attempt still in progress is not evidence
    const inProgress: EvidenceProvenance['attemptStatus'] = 'in_progress';
    // @ts-expect-error unanswered questions produce no evidence, so evidence has no "unanswered" outcome
    const unanswered: ResponseEvidence['correct'] = 'unanswered';
    // @ts-expect-error GDL quizzes are outside the Exam Prep core
    const gdl: EvidenceProvenance['quizKind'] = 'gdl';
    assert.ok(inProgress && unanswered && gdl);
  });
});
