import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DomainValidationError,
  attemptId,
  chapterId,
  debtItemId,
  examId,
  learningUnitId,
  questionId,
  questionSourceId,
  quizId,
  requiredAssessmentId,
  syllabusTopicId,
} from '../../src/index.js';
import type { ChapterId, LearningUnitId, SyllabusTopicId } from '../../src/index.js';

const constructors = {
  examId,
  chapterId,
  syllabusTopicId,
  learningUnitId,
  questionId,
  questionSourceId,
  quizId,
  attemptId,
  requiredAssessmentId,
  debtItemId,
};

describe('branded identifiers', () => {
  for (const [name, make] of Object.entries(constructors)) {
    it(`${name} accepts a non-empty trimmed value and keeps it unchanged`, () => {
      assert.equal(make('abc-123'), 'abc-123');
    });

    it(`${name} rejects empty and whitespace-padded values`, () => {
      for (const bad of ['', ' ', ' abc', 'abc ', '\tabc']) {
        assert.throws(() => make(bad), (error: unknown) => error instanceof DomainValidationError && error.code === 'INVALID_ID');
      }
    });
  }

  it('keeps LearningUnit, SyllabusTopic and Chapter identities distinct at compile time', () => {
    const lu: LearningUnitId = learningUnitId('x');
    const topic: SyllabusTopicId = syllabusTopicId('x');
    const chapter: ChapterId = chapterId('x');
    // @ts-expect-error a LearningUnitId is not a SyllabusTopicId (LearningUnit != SyllabusTopic)
    const wrongTopic: SyllabusTopicId = lu;
    // @ts-expect-error a SyllabusTopicId is not a ChapterId (SyllabusTopic != Chapter)
    const wrongChapter: ChapterId = topic;
    // @ts-expect-error a ChapterId is not a LearningUnitId
    const wrongUnit: LearningUnitId = chapter;
    // @ts-expect-error a plain string is not a branded id
    const unbranded: LearningUnitId = 'x';
    // Runtime values are plain strings; the distinction is enforced by the type system.
    assert.deepEqual([wrongTopic, wrongChapter, wrongUnit, unbranded], ['x', 'x', 'x', 'x']);
  });
});
