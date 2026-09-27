// D-01 §3 steps 1–2: response weights and event evidence.

import { DomainValidationError } from '../domain/errors.js';
import type { LearningUnitResponseEvidence } from '../evidence/types.js';
import type { RetentionParameters } from '../parameters/parameterSet.js';

export interface EventEvidence {
  /** W = Σ w */
  readonly evidenceWeight: number;
  /** Σ w·c */
  readonly correctWeight: number;
  /** p = Σ w·c / W */
  readonly accuracy: number;
}

/** w = (1/m) × (c = 1 ? 1 : 1 − κ·d), with d defaulting per D-01 §4. */
export function responseWeight(response: LearningUnitResponseEvidence, retention: RetentionParameters): number {
  const difficulty = response.difficulty ?? retention.defaultDifficulty;
  const credit = response.correct ? 1 : 1 - retention.wrongHardDiscount * difficulty;
  return credit / response.unitMultiplicity;
}

function assertValidResponse(response: LearningUnitResponseEvidence): void {
  const multiplicityOk = Number.isInteger(response.unitMultiplicity) && response.unitMultiplicity >= 1;
  const difficultyOk =
    response.difficulty === null || (Number.isFinite(response.difficulty) && response.difficulty >= 0 && response.difficulty <= 1);
  if (!multiplicityOk || !difficultyOk) {
    throw new DomainValidationError('INVALID_RETENTION_EVENT', `Invalid response evidence for ${response.questionId}`, [
      `unitMultiplicity ${response.unitMultiplicity}`,
      `difficulty ${String(response.difficulty)}`,
    ]);
  }
}

/** Sums one event's responses. Requires at least one response. */
export function eventEvidence(
  responses: readonly LearningUnitResponseEvidence[],
  retention: RetentionParameters,
): EventEvidence {
  let evidenceWeight = 0;
  let correctWeight = 0;
  for (const response of responses) {
    assertValidResponse(response);
    const w = responseWeight(response, retention);
    evidenceWeight += w;
    if (response.correct) correctWeight += w;
  }
  return { evidenceWeight, correctWeight, accuracy: correctWeight / evidenceWeight };
}
