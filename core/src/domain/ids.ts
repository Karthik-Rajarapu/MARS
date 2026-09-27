import { isNonEmptyTrimmed } from '../internal/checks.js';
import { DomainValidationError } from './errors.js';

declare const idKind: unique symbol;

/**
 * A branded string identifier. Brands are compile-time only: ids of different
 * kinds cannot be mixed up (e.g. a LearningUnitId is never a SyllabusTopicId).
 */
export type Id<Kind extends string> = string & { readonly [idKind]: Kind };

export type ExamId = Id<'Exam'>;
export type ChapterId = Id<'Chapter'>;
export type SyllabusTopicId = Id<'SyllabusTopic'>;
export type LearningUnitId = Id<'LearningUnit'>;
export type QuestionId = Id<'Question'>;
export type QuestionSourceId = Id<'QuestionSource'>;
export type QuizId = Id<'Quiz'>;
export type AttemptId = Id<'QuizAttempt'>;
export type RequiredAssessmentId = Id<'RequiredAssessment'>;
export type DebtItemId = Id<'DebtItem'>;

function makeId<Kind extends string>(kind: Kind, value: string): Id<Kind> {
  if (typeof value !== 'string' || !isNonEmptyTrimmed(value)) {
    throw new DomainValidationError('INVALID_ID', `${kind} id must be a non-empty string without surrounding whitespace`, [
      String(value),
    ]);
  }
  return value as Id<Kind>;
}

export const examId = (value: string): ExamId => makeId('Exam', value);
export const chapterId = (value: string): ChapterId => makeId('Chapter', value);
export const syllabusTopicId = (value: string): SyllabusTopicId => makeId('SyllabusTopic', value);
export const learningUnitId = (value: string): LearningUnitId => makeId('LearningUnit', value);
export const questionId = (value: string): QuestionId => makeId('Question', value);
export const questionSourceId = (value: string): QuestionSourceId => makeId('QuestionSource', value);
export const quizId = (value: string): QuizId => makeId('Quiz', value);
export const attemptId = (value: string): AttemptId => makeId('QuizAttempt', value);
export const requiredAssessmentId = (value: string): RequiredAssessmentId => makeId('RequiredAssessment', value);
export const debtItemId = (value: string): DebtItemId => makeId('DebtItem', value);
