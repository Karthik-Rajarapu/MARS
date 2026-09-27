// Assessment facts: quizzes, attempts and responses. Immutable once constructed.

import { deepFreeze } from '../internal/freeze.js';
import { hasDuplicates, isFiniteInRange } from '../internal/checks.js';
import { DomainValidationError } from './errors.js';
import type { AttemptId, DebtItemId, QuestionId, QuizId, RequiredAssessmentId } from './ids.js';
import type { LocalDate } from './localDate.js';

/** Exam Prep quiz kinds handled by the deterministic core. */
export type QuizKind =
  | 'baseline'
  | 'primary_recommended'
  | 'primary_topic_focus'
  | 'extension'
  | 'retry'
  | 'debt_clearing'
  | 'post_log'
  | 'manual_revision';

/** What a quiz was issued to resolve (DEBT-03, A-15). The core never infers a target. */
export type IssuedFor =
  | { readonly type: 'required_assessment'; readonly id: RequiredAssessmentId }
  | { readonly type: 'debt_item'; readonly id: DebtItemId };

type TargetType = IssuedFor['type'] | 'none';

/**
 * Which targets each quiz kind may carry. Only primary, topic-focus, retry and
 * debt-clearing quizzes can resolve a required assessment or debt item (Q-13, EXT-05).
 */
const PERMITTED_TARGETS: Readonly<Record<QuizKind, readonly TargetType[]>> = deepFreeze({
  primary_recommended: ['required_assessment', 'none'],
  primary_topic_focus: ['required_assessment', 'none'],
  retry: ['required_assessment', 'debt_item', 'none'],
  debt_clearing: ['debt_item'],
  extension: ['none'],
  baseline: ['none'],
  post_log: ['none'],
  manual_revision: ['none'],
});

export interface Quiz {
  readonly id: QuizId;
  readonly kind: QuizKind;
  readonly questionIds: readonly QuestionId[];
  readonly issuedFor: IssuedFor | null;
}

export type QuizInput = Quiz;

export function quiz(input: QuizInput): Quiz {
  const problems: string[] = [];
  const permitted = PERMITTED_TARGETS[input.kind];
  if (permitted === undefined) problems.push(`unknown quiz kind ${String(input.kind)}`);
  else if (!permitted.includes(input.issuedFor?.type ?? 'none')) {
    problems.push(`a ${input.kind} quiz cannot be issued for ${input.issuedFor?.type ?? 'nothing'}`);
  }
  if (input.questionIds.length === 0) problems.push('a quiz has at least one question');
  if (hasDuplicates(input.questionIds)) problems.push('duplicate question in quiz');
  if (problems.length > 0) throw new DomainValidationError('INVALID_QUIZ', `Invalid quiz ${input.id}`, problems);

  return deepFreeze({
    id: input.id,
    kind: input.kind,
    questionIds: [...input.questionIds],
    issuedFor: input.issuedFor === null ? null : { ...input.issuedFor },
  });
}

export type ResponseOutcome = 'correct' | 'incorrect' | 'unanswered';

export interface QuizResponse {
  readonly questionId: QuestionId;
  readonly outcome: ResponseOutcome;
  /** Optional stated confidence normalized to [0, 1]. A prediction, never evidence (CONF-01). */
  readonly confidence: number | null;
}

/**
 * `submitted`: finished by the student. `abandoned`: left or closed at day end. Its
 * answered responses are still evidence, but it is never completed (CMP-05, EXT-04).
 */
export type AttemptStatus = 'submitted' | 'abandoned';

export interface QuizAttempt {
  readonly id: AttemptId;
  readonly quizId: QuizId;
  /** Local calendar date of the attempt (decision G). */
  readonly date: LocalDate;
  readonly status: AttemptStatus;
  /** Exactly one response per quiz question, in any order. */
  readonly responses: readonly QuizResponse[];
}

export type QuizAttemptInput = QuizAttempt;

export function quizAttempt(input: QuizAttemptInput, forQuiz: Quiz): QuizAttempt {
  const problems: string[] = [];
  if (input.quizId !== forQuiz.id) problems.push('attempt does not reference the given quiz');
  if (input.status !== 'submitted' && input.status !== 'abandoned') problems.push(`unknown status ${String(input.status)}`);
  const answeredIds = input.responses.map((r) => r.questionId);
  const quizQuestions = new Set<string>(forQuiz.questionIds);
  if (hasDuplicates(answeredIds)) problems.push('more than one response for a question');
  if (answeredIds.some((id) => !quizQuestions.has(id))) problems.push('response for a question not in the quiz');
  if (answeredIds.length !== forQuiz.questionIds.length || new Set(answeredIds).size !== quizQuestions.size) {
    problems.push('every quiz question needs exactly one response');
  }
  for (const response of input.responses) {
    if (!['correct', 'incorrect', 'unanswered'].includes(response.outcome)) problems.push(`unknown outcome ${String(response.outcome)}`);
    if (response.confidence !== null && !isFiniteInRange(response.confidence, 0, 1)) {
      problems.push(`confidence for ${response.questionId} must be in [0, 1] or null`);
    }
  }
  if (problems.length > 0) throw new DomainValidationError('INVALID_ATTEMPT', `Invalid attempt ${input.id}`, problems);

  return deepFreeze({
    id: input.id,
    quizId: input.quizId,
    date: input.date,
    status: input.status,
    responses: input.responses.map((r) => ({ questionId: r.questionId, outcome: r.outcome, confidence: r.confidence })),
  });
}
