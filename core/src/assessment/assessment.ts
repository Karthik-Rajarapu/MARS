/**
 * Assessment scoring and qualifying status (FUNCTIONAL_SPEC §5.7, CMP-01…05).
 *
 *   score      = points earned / points possible for the attempt          (CMP-01, A-02)
 *   qualifying = submitted ∧ score ≥ QUALIFYING_SCORE                     (CMP-02)
 *
 * A qualifying attempt is completed (C-02). Every answered response of a submitted or abandoned
 * attempt is evidence; unanswered questions produce none (CMP-03, CMP-05, EXT-04). An abandoned
 * attempt never qualifies (decision E). 35% is completion, not mastery (CMP-04): nothing here
 * touches retention or mastery. Which item an attempt clears is Revision Debt's job (DEBT-03).
 */
import { InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ParameterSet } from '../parameters.ts';

/** QuizAttempt.status (DOMAIN_MODEL). Only finished attempts are scored. */
export type AttemptStatus = 'in_progress' | 'submitted' | 'abandoned';

/** One question presented in the attempt, with the student's answer if any. */
export interface ScoredQuestion {
  readonly questionId: string;
  /** Points the question is worth in this attempt (> 0). */
  readonly pointsPossible: number;
  /**
   * The answered response, or null when unanswered. `pointsEarned` ∈ [0, pointsPossible] from
   * deterministic scoring (A-03). Negative marking is never applied to it (CMP-01, A-02).
   */
  readonly answer: { readonly pointsEarned: number } | null;
}

export interface AttemptScoringInput {
  readonly status: AttemptStatus;
  /** Every question presented in the attempt, answered or not. */
  readonly questions: readonly ScoredQuestion[];
}

export interface AttemptScore {
  readonly status: Exclude<AttemptStatus, 'in_progress'>;
  readonly pointsEarned: number;
  readonly pointsPossible: number;
  /** CMP-01: points earned / points possible over every presented question. */
  readonly score: number;
  /** CMP-02: submitted and score ≥ QUALIFYING_SCORE. Never set manually (DOMAIN_MODEL QuizAttempt). */
  readonly qualifying: boolean;
  /** "Completed" in the debt rules means qualifying (C-02). */
  readonly completed: boolean;
  /** CMP-03: a submitted attempt below QUALIFYING_SCORE triggers low-score recovery (REC-*). */
  readonly lowScoreRecovery: boolean;
  /** Answered questions: the attempt's evidence (CMP-03, CMP-05, EXT-04). */
  readonly evidenceQuestionIds: readonly string[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

/** Scores a finished attempt (CMP-01…05). An in-progress attempt is not scorable. */
export function scoreAttempt(input: AttemptScoringInput, params: ParameterSet): AttemptScore {
  if (input.status === 'in_progress') {
    throw new InvalidInputError('An in-progress attempt is not scored; only submitted or abandoned attempts are');
  }
  if (input.questions.length === 0) {
    throw new InvalidInputError('An attempt has at least one question (CMP-01 needs points possible > 0)');
  }
  const seen = new Set<string>();
  let pointsPossible = 0;
  let pointsEarned = 0;
  const evidenceQuestionIds: string[] = [];
  for (const question of input.questions) {
    if (seen.has(question.questionId)) {
      throw new InvalidInputError(`Question "${question.questionId}" appears twice in the attempt`);
    }
    seen.add(question.questionId);
    if (!Number.isFinite(question.pointsPossible) || question.pointsPossible <= 0) {
      throw new InvalidInputError(`pointsPossible of "${question.questionId}" must be > 0, got ${question.pointsPossible}`);
    }
    pointsPossible += question.pointsPossible;
    if (question.answer !== null) {
      const earned = question.answer.pointsEarned;
      if (!Number.isFinite(earned) || earned < 0 || earned > question.pointsPossible) {
        throw new InvalidInputError(
          `pointsEarned of "${question.questionId}" must be in [0, ${question.pointsPossible}] (no negative marking, A-02), got ${earned}`,
        );
      }
      pointsEarned += earned;
      evidenceQuestionIds.push(question.questionId);
    }
  }
  const score = pointsEarned / pointsPossible;
  const submitted = input.status === 'submitted';
  const meetsThreshold = score >= params.assessment.qualifyingScore;
  const qualifying = submitted && meetsThreshold; // CMP-05: an abandoned attempt never qualifies
  return {
    status: input.status,
    pointsEarned,
    pointsPossible,
    score,
    qualifying,
    completed: qualifying,
    lowScoreRecovery: submitted && !meetsThreshold,
    evidenceQuestionIds,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/** Re-checks that a score object is internally consistent with the parameter set (used by Revision Debt). */
export function validateAttemptScore(score: AttemptScore, params: ParameterSet): void {
  if (score.status !== 'submitted' && score.status !== 'abandoned') {
    throw new InvalidInputError(`Unknown attempt status "${String(score.status)}"`);
  }
  if (!Number.isFinite(score.score) || score.score < 0 || score.score > 1) {
    throw new InvalidInputError(`score must be in [0, 1], got ${score.score}`);
  }
  const qualifying = score.status === 'submitted' && score.score >= params.assessment.qualifyingScore;
  if (score.qualifying !== qualifying || score.completed !== qualifying) {
    throw new InvalidInputError('qualifying/completed must be derived from the score (CMP-02); they are never set manually');
  }
}
