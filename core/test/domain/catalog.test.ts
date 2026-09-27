import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DomainValidationError,
  chapter,
  chapterId,
  exam,
  examId,
  isExamLevel,
  learningUnit,
  learningUnitId,
  questionSourceId,
  syllabus,
  syllabusTopic,
  syllabusTopicId,
} from '../../src/index.js';
import type { Chapter, LearningUnit, SyllabusTopic } from '../../src/index.js';
import { aLearningUnit, aQuestion, aSource, aSyllabus } from '../support/builders.js';

const failsWith = (code: string) => (error: unknown) => error instanceof DomainValidationError && error.code === code;

describe('Question and QuestionSource', () => {
  it('builds a valid, frozen question', () => {
    const q = aQuestion();
    assert.ok(Object.isFrozen(q));
    assert.ok(Object.isFrozen(q.topicIds));
  });

  it('rejects invalid level, difficulty and points', () => {
    for (const overrides of [
      { level: 0 as never },
      { level: 5 as never },
      { difficulty: -0.01 },
      { difficulty: 1.01 },
      { difficulty: Number.NaN },
      { points: 0 },
      { points: Number.POSITIVE_INFINITY },
    ]) {
      assert.throws(() => aQuestion(overrides), failsWith('INVALID_QUESTION'), JSON.stringify(overrides));
    }
  });

  it('accepts a missing difficulty (the model default applies later, D-01 §4)', () => {
    assert.equal(aQuestion({ difficulty: null }).difficulty, null);
  });

  it('requires at least one syllabus topic and no duplicate mappings', () => {
    assert.throws(() => aQuestion({ topicIds: [] }), failsWith('INVALID_QUESTION'));
    assert.throws(() => aQuestion({ topicIds: [syllabusTopicId('t'), syllabusTopicId('t')] }), failsWith('INVALID_QUESTION'));
    assert.throws(
      () => aQuestion({ learningUnitIds: [learningUnitId('u'), learningUnitId('u')] }),
      failsWith('INVALID_QUESTION'),
    );
  });

  it('allows a question not yet mapped to any learning unit', () => {
    assert.deepEqual(aQuestion({ learningUnitIds: [] }).learningUnitIds, []);
  });

  it('requires the source reference to match the provided source', () => {
    assert.throws(() => aQuestion({ sourceId: questionSourceId('other') }, aSource()), failsWith('INVALID_QUESTION'));
  });

  it('official PYQs are exam-level (L3/L4) only and never flagged exam-equivalent (DIF-03, D-03 §4)', () => {
    const pyq = aSource('official_pyq');
    assert.doesNotThrow(() => aQuestion({ level: 3 }, pyq));
    assert.doesNotThrow(() => aQuestion({ level: 4 }, pyq));
    assert.throws(() => aQuestion({ level: 2 }, pyq), failsWith('INVALID_QUESTION'));
    assert.throws(() => aQuestion({ level: 3, examEquivalent: true }, pyq), failsWith('INVALID_QUESTION'));
  });

  it('exam-equivalent questions come from trusted databases at L3/L4 only (C-06, Q-07)', () => {
    assert.doesNotThrow(() => aQuestion({ level: 4, examEquivalent: true }, aSource('trusted_database')));
    assert.throws(() => aQuestion({ level: 2, examEquivalent: true }, aSource('trusted_database')), failsWith('INVALID_QUESTION'));
    assert.throws(() => aQuestion({ level: 3, examEquivalent: true }, aSource('practice_material')), failsWith('INVALID_QUESTION'));
  });

  it('classifies exam levels per DIF-03', () => {
    assert.deepEqual(([1, 2, 3, 4] as const).map(isExamLevel), [false, false, true, true]);
  });
});

describe('Exam, Chapter, SyllabusTopic, Syllabus', () => {
  it('builds a valid syllabus with topics nested under chapters', () => {
    const s = aSyllabus();
    assert.equal(s.chapters.length, 2);
    assert.equal(s.topics.length, 3);
    assert.ok(Object.isFrozen(s.topics));
  });

  it('builds an exam', () => {
    assert.equal(exam({ id: examId('exam-1') }).id, 'exam-1');
  });

  it('rejects topics that reference an unknown chapter', () => {
    assert.throws(
      () =>
        syllabus({
          examId: examId('e'),
          version: 'v',
          chapters: [chapter({ id: chapterId('c1') })],
          topics: [syllabusTopic({ id: syllabusTopicId('t1'), chapterId: chapterId('missing'), order: 0 })],
        }),
      failsWith('INVALID_SYLLABUS'),
    );
  });

  it('rejects duplicate chapter or topic ids, chapters without topics, and an empty version', () => {
    const c1 = chapter({ id: chapterId('c1') });
    const t1 = syllabusTopic({ id: syllabusTopicId('t1'), chapterId: chapterId('c1'), order: 0 });
    const cases = [
      { examId: examId('e'), version: 'v', chapters: [c1, c1], topics: [t1] },
      { examId: examId('e'), version: 'v', chapters: [c1], topics: [t1, t1] },
      { examId: examId('e'), version: 'v', chapters: [c1, chapter({ id: chapterId('c2') })], topics: [t1] },
      { examId: examId('e'), version: '', chapters: [c1], topics: [t1] },
      { examId: examId('e'), version: 'v', chapters: [], topics: [] },
    ];
    for (const input of cases) {
      assert.throws(() => syllabus(input), failsWith('INVALID_SYLLABUS'));
    }
  });

  it('rejects a negative or non-integer topic order', () => {
    for (const order of [-1, 0.5]) {
      assert.throws(
        () => syllabusTopic({ id: syllabusTopicId('t'), chapterId: chapterId('c'), order }),
        failsWith('INVALID_SYLLABUS'),
      );
    }
  });
});

describe('LearningUnit', () => {
  it('maps to one or more syllabus topics (KN-01)', () => {
    const lu = aLearningUnit();
    assert.deepEqual(lu.topicIds, ['topic-1']);
    assert.doesNotThrow(() =>
      learningUnit({ id: learningUnitId('lu'), topicIds: [syllabusTopicId('a'), syllabusTopicId('b')] }),
    );
  });

  it('rejects an empty or duplicated topic mapping', () => {
    assert.throws(() => learningUnit({ id: learningUnitId('lu'), topicIds: [] }), failsWith('INVALID_LEARNING_UNIT'));
    assert.throws(
      () => learningUnit({ id: learningUnitId('lu'), topicIds: [syllabusTopicId('a'), syllabusTopicId('a')] }),
      failsWith('INVALID_LEARNING_UNIT'),
    );
  });

  it('keeps LearningUnit, SyllabusTopic and Chapter structurally distinct', () => {
    const lu: LearningUnit = aLearningUnit();
    const [topic] = aSyllabus().topics;
    const [ch] = aSyllabus().chapters;
    assert.ok(topic && ch);
    // @ts-expect-error a LearningUnit is not a SyllabusTopic
    const asTopic: SyllabusTopic = lu;
    // @ts-expect-error a SyllabusTopic is not a Chapter
    const asChapter: Chapter = topic;
    // @ts-expect-error a Chapter is not a LearningUnit
    const asUnit: LearningUnit = ch;
    assert.ok(asTopic && asChapter && asUnit);
  });
});
