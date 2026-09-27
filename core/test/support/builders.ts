// Fixture builders: valid-by-default domain facts with targeted overrides.
import {
  chapter,
  chapterId,
  learningUnit,
  learningUnitId,
  localDate,
  question,
  questionId,
  questionSource,
  questionSourceId,
  quiz,
  quizAttempt,
  quizId,
  attemptId,
  syllabus,
  syllabusTopic,
  syllabusTopicId,
  examId,
} from '../../src/index.js';
import type {
  Question,
  QuestionInput,
  QuestionSource,
  QuestionSourceType,
  Quiz,
  QuizAttempt,
  QuizAttemptInput,
  QuizInput,
  Syllabus,
} from '../../src/index.js';

export function aSource(type: QuestionSourceType = 'trusted_database', id = `src-${type}`): QuestionSource {
  return questionSource({ id: questionSourceId(id), type });
}

export function aQuestionInput(overrides: Partial<QuestionInput> = {}): QuestionInput {
  return {
    id: questionId('q-1'),
    sourceId: questionSourceId('src-trusted_database'),
    level: 1,
    difficulty: 0.5,
    points: 1,
    topicIds: [syllabusTopicId('topic-1')],
    learningUnitIds: [learningUnitId('lu-1')],
    examEquivalent: false,
    ...overrides,
  };
}

export function aQuestion(overrides: Partial<QuestionInput> = {}, source: QuestionSource = aSource()): Question {
  return question(aQuestionInput({ sourceId: source.id, ...overrides }), source);
}

export function aSyllabus(): Syllabus {
  return syllabus({
    examId: examId('exam-1'),
    version: '2026',
    chapters: [chapter({ id: chapterId('ch-1') }), chapter({ id: chapterId('ch-2') })],
    topics: [
      syllabusTopic({ id: syllabusTopicId('topic-1'), chapterId: chapterId('ch-1'), order: 0 }),
      syllabusTopic({ id: syllabusTopicId('topic-2'), chapterId: chapterId('ch-1'), order: 1 }),
      syllabusTopic({ id: syllabusTopicId('topic-3'), chapterId: chapterId('ch-2'), order: 0 }),
    ],
  });
}

export function aLearningUnit() {
  return learningUnit({ id: learningUnitId('lu-1'), topicIds: [syllabusTopicId('topic-1')] });
}

export function aQuizInput(overrides: Partial<QuizInput> = {}): QuizInput {
  return {
    id: quizId('quiz-1'),
    kind: 'primary_recommended',
    questionIds: [questionId('q-1'), questionId('q-2')],
    issuedFor: null,
    ...overrides,
  };
}

export function aQuiz(overrides: Partial<QuizInput> = {}): Quiz {
  return quiz(aQuizInput(overrides));
}

export function anAttemptInput(forQuiz: Quiz, overrides: Partial<QuizAttemptInput> = {}): QuizAttemptInput {
  return {
    id: attemptId('attempt-1'),
    quizId: forQuiz.id,
    date: localDate(2026, 9, 27),
    status: 'submitted',
    responses: forQuiz.questionIds.map((id) => ({ questionId: id, outcome: 'correct' as const, confidence: null })),
    ...overrides,
  };
}

export function anAttempt(forQuiz: Quiz, overrides: Partial<QuizAttemptInput> = {}): QuizAttempt {
  return quizAttempt(anAttemptInput(forQuiz, overrides), forQuiz);
}
