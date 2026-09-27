// Level taxonomy (DIF-03, MAS-01). These are structural product definitions,
// not tunable model parameters.

/** L1 Conceptual · L2 Problem-based · L3 PYQ · L4 Tough exam-level PYQ. */
export type QuestionLevel = 1 | 2 | 3 | 4;

/** A learning unit's demonstrated level. 0 = nothing demonstrated yet. */
export type MasteryLevel = 0 | QuestionLevel;

export function isQuestionLevel(value: number): value is QuestionLevel {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** L3 and L4 are exam levels: official PYQs, or trusted exam-equivalent questions (C-06). */
export function isExamLevel(level: QuestionLevel): boolean {
  return level === 3 || level === 4;
}
