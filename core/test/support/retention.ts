// Builders for D-01 retention tests.
import { learningUnitId, questionId } from '../../src/index.js';
import type { LearningUnitEvidence, LearningUnitResponseEvidence, LocalDate, QuizKind, RetentionEvidenceEvent } from '../../src/index.js';

export const LU = learningUnitId('lu-1');

/** Approved tolerance for continuous values (D-22). */
export const TOLERANCE = 1e-9;

export function closeTo(actual: number | null, expected: number, label = ''): boolean {
  return actual !== null && Math.abs(actual - expected) <= TOLERANCE ? true : failClose(actual, expected, label);
}

function failClose(actual: number | null, expected: number, label: string): never {
  throw new Error(`${label}: expected ${expected} ± ${TOLERANCE}, got ${actual}`);
}

/** Rounds to 3 decimals, the precision printed in the decision record tables. */
export const round3 = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000);

let sequence = 0;

export function response(
  correct: boolean,
  options: { difficulty?: number | null; unitMultiplicity?: number; baseline?: boolean } = {},
): LearningUnitResponseEvidence {
  sequence += 1;
  return {
    questionId: questionId(`q-${sequence}`),
    correct,
    confidence: null,
    level: 1,
    sourceType: 'trusted_database',
    examEquivalent: false,
    difficulty: options.difficulty === undefined ? 0.5 : options.difficulty,
    firstResponse: true,
    baseline: options.baseline ?? false,
    unitMultiplicity: options.unitMultiplicity ?? 1,
  };
}

/** `correct` right answers and `total - correct` wrong answers of the given difficulty. */
export function responses(correct: number, total: number, wrongDifficulty: number): LearningUnitResponseEvidence[] {
  return [
    ...Array.from({ length: correct }, () => response(true)),
    ...Array.from({ length: total - correct }, () => response(false, { difficulty: wrongDifficulty })),
  ];
}

export function event(
  date: LocalDate,
  scheduledIntervalDays: number,
  items: readonly LearningUnitResponseEvidence[],
  quizKind: QuizKind = 'primary_recommended',
): RetentionEvidenceEvent {
  const evidence: LearningUnitEvidence = { learningUnitId: LU, responses: items };
  return { date, quizKind, scheduledIntervalDays, evidence };
}
