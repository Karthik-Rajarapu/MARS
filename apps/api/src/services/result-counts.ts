/**
 * Per-unit answer counts for the post-quiz result (POST-01 "what was retained"). Pure. The input is each response's
 * correctness and the learning units it was linked to at submission, as stored in quiz_response: the bank version the
 * quiz was built from, never the bank that is current when the result is read.
 */
import type { QuizResult } from '@mars/contracts';

export interface CountedResponse {
  readonly luIds: readonly string[];
  readonly correct: boolean;
}

export interface UnitCounts {
  readonly questionsAsked: number;
  readonly answeredCorrectly: number;
}

export function unitAnswerCounts(responses: readonly CountedResponse[]): Map<string, UnitCounts> {
  const counts = new Map<string, UnitCounts>();
  for (const r of responses) {
    for (const lu of new Set(r.luIds)) {
      const c = counts.get(lu) ?? { questionsAsked: 0, answeredCorrectly: 0 };
      counts.set(lu, { questionsAsked: c.questionsAsked + 1, answeredCorrectly: c.answeredCorrectly + (r.correct ? 1 : 0) });
    }
  }
  return counts;
}

export function countsFor(counts: ReadonlyMap<string, UnitCounts>, luId: string): UnitCounts {
  return counts.get(luId) ?? { questionsAsked: 0, answeredCorrectly: 0 };
}

/** Whether a stored result predates the per-unit counts (results are stored as JSON at submission). */
export function lacksUnitCounts(result: QuizResult): boolean {
  return result.units.some((u) => typeof u.questionsAsked !== 'number' || typeof u.answeredCorrectly !== 'number');
}

/** Fills the counts of every unit from the stored responses; every other field is kept as stored. */
export function withUnitCounts(result: QuizResult, counts: ReadonlyMap<string, UnitCounts>): QuizResult {
  return { ...result, units: result.units.map((u) => ({ ...u, ...countsFor(counts, u.learningUnitId) })) };
}
