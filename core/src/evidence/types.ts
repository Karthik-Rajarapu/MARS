// Contracts for the evidence layer. Extraction itself is implemented in a later
// milestone. These types fix what it consumes and produces.
//
// Evidence = the ANSWERED responses of submitted AND abandoned attempts
// (CMP-05, EXT-04). Unanswered questions produce none.

import type { AttemptStatus, IssuedFor, Quiz, QuizAttempt, QuizKind } from '../domain/assessment.js';
import type { Question, QuestionSource, QuestionSourceType } from '../domain/catalog.js';
import type { AttemptId, LearningUnitId, QuestionId, QuestionSourceId, QuizId, SyllabusTopicId } from '../domain/ids.js';
import type { QuestionLevel } from '../domain/levels.js';
import type { LocalDate } from '../domain/localDate.js';

/** Where a piece of evidence came from. */
export interface EvidenceProvenance {
  readonly attemptId: AttemptId;
  readonly quizId: QuizId;
  readonly quizKind: QuizKind;
  readonly date: LocalDate;
  /** Abandoned attempts contribute answered responses but are never completed. */
  readonly attemptStatus: AttemptStatus;
  /** The explicit target the quiz was issued for, if any (A-15). */
  readonly issuedFor: IssuedFor | null;
}

/** One answered response, with the question facts the models need. */
export interface ResponseEvidence {
  readonly questionId: QuestionId;
  readonly correct: boolean;
  /** Stated confidence in [0, 1], a prediction only (CONF-01). */
  readonly confidence: number | null;
  readonly level: QuestionLevel;
  readonly sourceType: QuestionSourceType;
  readonly examEquivalent: boolean;
  /** Normalized difficulty, or null (the D-01 default applies). */
  readonly difficulty: number | null;
  /** True iff this is the student's first-ever response to the question. Only first responses count toward mastery (A-13). */
  readonly firstResponse: boolean;
  /** True for baseline-assessment evidence (reduced weight; never toward L4 or retention cycles, BASE-03). */
  readonly baseline: boolean;
}

/** A response as evidence for one learning unit. */
export interface LearningUnitResponseEvidence extends ResponseEvidence {
  /** Number of learning units the question maps to. Evidence is split 1/m (D-01 §3). */
  readonly unitMultiplicity: number;
}

export interface LearningUnitEvidence {
  readonly learningUnitId: LearningUnitId;
  readonly responses: readonly LearningUnitResponseEvidence[];
}

export interface TopicEvidence {
  readonly topicId: SyllabusTopicId;
  readonly responses: readonly ResponseEvidence[];
}

/** Everything one attempt contributes as evidence. */
export interface AssessmentEvidence {
  readonly provenance: EvidenceProvenance;
  /** All answered responses, in quiz order. */
  readonly responses: readonly ResponseEvidence[];
  readonly byLearningUnit: readonly LearningUnitEvidence[];
  readonly byTopic: readonly TopicEvidence[];
}

/** Questions the student had answered before this attempt (first-response semantics). */
export interface AnsweredQuestionHistory {
  readonly answeredQuestionIds: ReadonlySet<QuestionId>;
}

export interface EvidenceExtractionInput {
  readonly quiz: Quiz;
  readonly attempt: QuizAttempt;
  readonly questions: ReadonlyMap<QuestionId, Question>;
  readonly sources: ReadonlyMap<QuestionSourceId, QuestionSource>;
  readonly history: AnsweredQuestionHistory;
}

/** Signature of the (future) pure extraction function. */
export type ExtractEvidence = (input: EvidenceExtractionInput) => AssessmentEvidence;
