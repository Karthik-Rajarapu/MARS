// D-01: applying one evidence event (one attempt × one learning unit) to a RetentionState.

import type { QuizKind } from '../domain/assessment.js';
import { DomainValidationError } from '../domain/errors.js';
import type { LocalDate } from '../domain/localDate.js';
import type { LearningUnitEvidence } from '../evidence/types.js';
import { explained, reason } from '../explain/reason.js';
import type { Explained, Reason } from '../explain/reason.js';
import { assertSameVersions } from '../internal/versions.js';
import type { ParameterSet, RetentionParameters } from '../parameters/parameterSet.js';
import { eventEvidence } from './evidenceWeight.js';
import type { EventEvidence } from './evidenceWeight.js';
import { growthFactor, nextHalfLife } from './halfLife.js';
import type { Growth } from './halfLife.js';
import { elapsedDaysSince, recallAfter } from './recall.js';
import type { RetentionState } from './state.js';

export interface RetentionEvidenceEvent {
  /** Local date of the attempt (decision G). */
  readonly date: LocalDate;
  readonly quizKind: QuizKind;
  /** I_sched: the interval D-02 scheduled for this review, in whole days. */
  readonly scheduledIntervalDays: number;
  /** Answered responses for this LU (submitted or abandoned attempt). */
  readonly evidence: LearningUnitEvidence;
}

/** What one applied event contributed (D-01 §2). */
export interface RetentionEventSummary {
  /** Δt: whole local days since the last evidence. 0 = same local day. */
  readonly elapsedDays: number;
  /** W */
  readonly evidenceWeight: number;
  /** Σ w·c */
  readonly correctWeight: number;
  /** p */
  readonly accuracy: number;
  /** R_pred: internal recall the model predicted just before this event. */
  readonly predictedRecallBefore: number;
  /** G */
  readonly growthFactor: number;
  /** B, or null when not used. */
  readonly spacingFactor: number | null;
}

export interface RetentionUpdate {
  readonly state: RetentionState;
  /** null when nothing was applied (exited LU, or baseline-only evidence). */
  readonly event: RetentionEventSummary | null;
}

function assertValidEvent(state: RetentionState, event: RetentionEvidenceEvent): void {
  const problems: string[] = [];
  if (event.evidence.learningUnitId !== state.learningUnitId) problems.push('evidence is for a different learning unit');
  if (!Number.isInteger(event.scheduledIntervalDays) || event.scheduledIntervalDays < 1) {
    problems.push(`scheduledIntervalDays must be a positive integer, got ${event.scheduledIntervalDays}`);
  }
  if (problems.length > 0) throw new DomainValidationError('INVALID_RETENTION_EVENT', 'Invalid retention event', problems);
}

/** D′ = p on first evidence, otherwise (K·D + W·p) / (K + W). */
function nextDemonstratedRetention(state: RetentionState, evidence: EventEvidence, retention: RetentionParameters): number {
  const previous = state.demonstratedRetention;
  if (previous === null || state.cumulativeEvidenceWeight === 0) return evidence.accuracy;
  const k = retention.priorPseudoCount;
  return (k * previous + evidence.evidenceWeight * evidence.accuracy) / (k + evidence.evidenceWeight);
}

function halfLifeReasons(
  evidence: EventEvidence,
  elapsedDays: number,
  growth: Growth,
  before: number,
  after: number,
  retention: RetentionParameters,
): Reason[] {
  const accuracy = evidence.accuracy;
  const change = { accuracy, previousHalfLifeDays: before, halfLifeDays: after };
  const reasons: Reason[] = [];
  if (accuracy < retention.targetRecall) reasons.push(reason('RET_WEAKENED', change));
  else if (elapsedDays === 0) reasons.push(reason('RET_SAME_DAY_NO_GROWTH'));
  else if (accuracy === retention.targetRecall) reasons.push(reason('RET_HELD'));
  else {
    reasons.push(reason('RET_STRENGTHENED', change));
    const spacing = growth.spacingFactor ?? 1;
    if (spacing > 1) reasons.push(reason('RET_STRENGTHENED_AFTER_DELAY', { elapsedDays, spacingFactor: spacing }));
    if (spacing < 1) reasons.push(reason('RET_EARLY_REVIEW_REDUCED_GAIN', { elapsedDays, spacingFactor: spacing }));
  }
  const unclamped = before * growth.growthFactor;
  if (unclamped > retention.maxHalfLifeDays) reasons.push(reason('RET_HALF_LIFE_CAPPED', { halfLifeDays: after }));
  if (unclamped < retention.minHalfLifeDays) reasons.push(reason('RET_HALF_LIFE_FLOORED', { halfLifeDays: after }));
  return reasons;
}

/**
 * Applies one evidence event. Pure: the same state, event and parameters always give
 * the same result. Baseline responses are never applied (BASE-03). An exited
 * (frozen) LU changes only through manual-revision evidence (EXIT-02, EXIT-03).
 */
export function updateRetention(
  state: RetentionState,
  event: RetentionEvidenceEvent,
  parameters: ParameterSet,
): Explained<RetentionUpdate> {
  assertSameVersions(state, parameters);
  assertValidEvent(state, event);
  const elapsedDays = elapsedDaysSince(state.lastEvidenceDate, event.date);
  const unchanged = (reasons: readonly Reason[]) =>
    explained<RetentionUpdate>(Object.freeze({ state, event: null }), reasons, parameters);

  if (state.frozen && event.quizKind !== 'manual_revision') return unchanged([reason('RET_FROZEN_EXITED')]);
  const applicable = event.evidence.responses.filter((response) => !response.baseline);
  if (applicable.length === 0) return unchanged([]);

  const retention = parameters.retention;
  const evidence = eventEvidence(applicable, retention);
  const growth = growthFactor(evidence.accuracy, elapsedDays, event.scheduledIntervalDays, retention);
  const halfLifeDays = nextHalfLife(state.halfLifeDays, growth.growthFactor, retention);
  const firstEvidence = state.demonstratedRetention === null;

  const nextState: RetentionState = Object.freeze({
    ...state,
    halfLifeDays,
    demonstratedRetention: nextDemonstratedRetention(state, evidence, retention),
    cumulativeEvidenceWeight: state.cumulativeEvidenceWeight + evidence.evidenceWeight,
    cumulativeCorrectWeight: state.cumulativeCorrectWeight + evidence.correctWeight,
    lastEvidenceDate: event.date,
  });
  const summary: RetentionEventSummary = Object.freeze({
    elapsedDays,
    evidenceWeight: evidence.evidenceWeight,
    correctWeight: evidence.correctWeight,
    accuracy: evidence.accuracy,
    predictedRecallBefore: recallAfter(elapsedDays, state.halfLifeDays),
    growthFactor: growth.growthFactor,
    spacingFactor: growth.spacingFactor,
  });

  const reasons: Reason[] = [];
  if (state.frozen) reasons.push(reason('RET_MANUAL_REVISION_EVIDENCE'));
  if (firstEvidence) reasons.push(reason('RET_FIRST_EVIDENCE', { accuracy: evidence.accuracy }));
  reasons.push(...halfLifeReasons(evidence, elapsedDays, growth, state.halfLifeDays, halfLifeDays, retention));

  return explained<RetentionUpdate>(Object.freeze({ state: nextState, event: summary }), reasons, parameters);
}
