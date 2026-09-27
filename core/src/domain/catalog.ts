// Reference data: exams, syllabus structure, learning units, questions and their sources.
// LearningUnit ≠ SyllabusTopic ≠ Chapter (KN-01). They are distinct entities with distinct ids.

import { deepFreeze } from '../internal/freeze.js';
import { hasDuplicates, isFiniteInRange, isNonEmptyTrimmed, isNonNegativeInteger } from '../internal/checks.js';
import { DomainValidationError } from './errors.js';
import type {
  ChapterId,
  ExamId,
  LearningUnitId,
  QuestionId,
  QuestionSourceId,
  SyllabusTopicId,
} from './ids.js';
import { isExamLevel, isQuestionLevel } from './levels.js';
import type { QuestionLevel } from './levels.js';

// ---------------------------------------------------------------------------
// Question sources (QS-01)

/** Strongest signal first: official PYQs, trusted databases, practice material. */
export type QuestionSourceType = 'official_pyq' | 'trusted_database' | 'practice_material';

const QUESTION_SOURCE_TYPES: readonly QuestionSourceType[] = Object.freeze([
  'official_pyq',
  'trusted_database',
  'practice_material',
]);

export interface QuestionSource {
  readonly id: QuestionSourceId;
  readonly type: QuestionSourceType;
}

export function questionSource(input: QuestionSource): QuestionSource {
  if (!QUESTION_SOURCE_TYPES.includes(input.type)) {
    throw new DomainValidationError('INVALID_QUESTION', 'Unknown question source type', [String(input.type)]);
  }
  return deepFreeze({ id: input.id, type: input.type });
}

// ---------------------------------------------------------------------------
// Questions

export interface Question {
  readonly id: QuestionId;
  readonly sourceId: QuestionSourceId;
  readonly level: QuestionLevel;
  /** Normalized difficulty in [0, 1] (D-01 §4); null when the source provides none. */
  readonly difficulty: number | null;
  /** Marks for objective scoring (CMP-01, A-03). */
  readonly points: number;
  readonly topicIds: readonly SyllabusTopicId[];
  /** May be empty: not every question is mapped to a learning unit yet. */
  readonly learningUnitIds: readonly LearningUnitId[];
  /** A trusted exam-equivalent question usable for L3/L4 evidence when PYQs are insufficient (C-06). */
  readonly examEquivalent: boolean;
}

export type QuestionInput = Question;

/**
 * Validates a question against its source. Official PYQ status is never a question
 * flag: it comes only from the source type (QS-02, QS-03).
 */
export function question(input: QuestionInput, source: QuestionSource): Question {
  const problems: string[] = [];
  if (input.sourceId !== source.id) problems.push('sourceId does not match the provided source');
  if (!isQuestionLevel(input.level)) problems.push('level must be 1, 2, 3 or 4');
  if (input.difficulty !== null && !isFiniteInRange(input.difficulty, 0, 1)) problems.push('difficulty must be in [0, 1] or null');
  if (!Number.isFinite(input.points) || input.points <= 0) problems.push('points must be a positive finite number');
  if (input.topicIds.length === 0) problems.push('a question maps to at least one syllabus topic');
  if (hasDuplicates(input.topicIds)) problems.push('duplicate topic mapping');
  if (hasDuplicates(input.learningUnitIds)) problems.push('duplicate learning-unit mapping');
  if (isQuestionLevel(input.level)) {
    if (source.type === 'official_pyq' && !isExamLevel(input.level)) problems.push('official PYQs are level 3 or 4 (DIF-03)');
    if (source.type === 'official_pyq' && input.examEquivalent) problems.push('an official PYQ is not exam-equivalent');
    if (input.examEquivalent && (source.type !== 'trusted_database' || !isExamLevel(input.level))) {
      problems.push('exam-equivalent questions come from trusted databases at level 3 or 4 (C-06)');
    }
  }
  if (problems.length > 0) throw new DomainValidationError('INVALID_QUESTION', `Invalid question ${input.id}`, problems);

  return deepFreeze({
    id: input.id,
    sourceId: input.sourceId,
    level: input.level,
    difficulty: input.difficulty,
    points: input.points,
    topicIds: [...input.topicIds],
    learningUnitIds: [...input.learningUnitIds],
    examEquivalent: input.examEquivalent,
  });
}

// ---------------------------------------------------------------------------
// Exam and syllabus structure

export interface Exam {
  readonly id: ExamId;
}

export function exam(input: Exam): Exam {
  return deepFreeze({ id: input.id });
}

/** An official syllabus grouping, and the primary reporting unit (KN-03). */
export interface Chapter {
  readonly id: ChapterId;
}

export function chapter(input: Chapter): Chapter {
  return deepFreeze({ id: input.id });
}

/** The finest official unit, inside exactly one chapter [A-04]. */
export interface SyllabusTopic {
  readonly id: SyllabusTopicId;
  readonly chapterId: ChapterId;
  /** Syllabus order within the chapter (used for deterministic tie-breaks). */
  readonly order: number;
}

export function syllabusTopic(input: SyllabusTopic): SyllabusTopic {
  if (!isNonNegativeInteger(input.order)) {
    throw new DomainValidationError('INVALID_SYLLABUS', 'Topic order must be a non-negative integer', [String(input.order)]);
  }
  return deepFreeze({ id: input.id, chapterId: input.chapterId, order: input.order });
}

/** One official syllabus version of an exam (SYL-04). */
export interface Syllabus {
  readonly examId: ExamId;
  readonly version: string;
  readonly chapters: readonly Chapter[];
  readonly topics: readonly SyllabusTopic[];
}

export function syllabus(input: Syllabus): Syllabus {
  const problems: string[] = [];
  const chapterIds = input.chapters.map((c) => c.id);
  const topicIds = input.topics.map((t) => t.id);
  if (!isNonEmptyTrimmed(input.version)) problems.push('version must be a non-empty trimmed string');
  if (chapterIds.length === 0) problems.push('a syllabus has at least one chapter');
  if (hasDuplicates(chapterIds)) problems.push('duplicate chapter id');
  if (hasDuplicates(topicIds)) problems.push('duplicate topic id');
  const known = new Set<string>(chapterIds);
  for (const topic of input.topics) {
    if (!known.has(topic.chapterId)) problems.push(`topic ${topic.id} references unknown chapter ${topic.chapterId}`);
  }
  const withTopics = new Set<string>(input.topics.map((t) => t.chapterId));
  for (const id of chapterIds) {
    if (!withTopics.has(id)) problems.push(`chapter ${id} has no topics`);
  }
  if (problems.length > 0) throw new DomainValidationError('INVALID_SYLLABUS', 'Invalid syllabus', problems);

  return deepFreeze({
    examId: input.examId,
    version: input.version,
    chapters: input.chapters.map((c) => chapter(c)),
    topics: input.topics.map((t) => syllabusTopic(t)),
  });
}

// ---------------------------------------------------------------------------
// Learning units

/** What the student learned (canonical, MARS-owned). Not a chapter, not a topic (KN-01). */
export interface LearningUnit {
  readonly id: LearningUnitId;
  /** One or more official syllabus topics this unit maps to (MODE-03). */
  readonly topicIds: readonly SyllabusTopicId[];
}

export function learningUnit(input: LearningUnit): LearningUnit {
  if (input.topicIds.length === 0 || hasDuplicates(input.topicIds)) {
    throw new DomainValidationError(
      'INVALID_LEARNING_UNIT',
      'A learning unit maps to one or more distinct syllabus topics',
      [input.id],
    );
  }
  return deepFreeze({ id: input.id, topicIds: [...input.topicIds] });
}
