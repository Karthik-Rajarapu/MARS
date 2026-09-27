// Public API of the MARS deterministic core. Only what is exported here is supported.
// Internal helpers (src/internal/) are deliberately not exported.

// Domain: identifiers
export {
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
} from './domain/ids.js';
export type {
  AttemptId,
  ChapterId,
  DebtItemId,
  ExamId,
  Id,
  LearningUnitId,
  QuestionId,
  QuestionSourceId,
  QuizId,
  RequiredAssessmentId,
  SyllabusTopicId,
} from './domain/ids.js';

// Domain: local dates (decision G)
export {
  addDays,
  compareLocalDates,
  daysBetween,
  formatLocalDate,
  fromDayNumber,
  isSameLocalDay,
  localDate,
  parseLocalDate,
  toDayNumber,
} from './domain/localDate.js';
export type { DayNumber, LocalDate } from './domain/localDate.js';

// Domain: levels, catalog and assessment facts
export { isExamLevel } from './domain/levels.js';
export type { MasteryLevel, QuestionLevel } from './domain/levels.js';
export { chapter, exam, learningUnit, question, questionSource, syllabus, syllabusTopic } from './domain/catalog.js';
export type {
  Chapter,
  Exam,
  LearningUnit,
  Question,
  QuestionInput,
  QuestionSource,
  QuestionSourceType,
  Syllabus,
  SyllabusTopic,
} from './domain/catalog.js';
export { quiz, quizAttempt } from './domain/assessment.js';
export type {
  AttemptStatus,
  IssuedFor,
  Quiz,
  QuizAttempt,
  QuizAttemptInput,
  QuizInput,
  QuizKind,
  QuizResponse,
  ResponseOutcome,
} from './domain/assessment.js';
export { DomainValidationError } from './domain/errors.js';
export type { DomainErrorCode } from './domain/errors.js';

// Parameters
export { PARAMETERS_V1 } from './parameters/parameterSetV1.js';
export { assertValidParameterSet, validateParameterSet } from './parameters/validate.js';
export type { ParameterIssue } from './parameters/validate.js';
export type {
  CompletionParameters,
  DebtParameters,
  EvidenceParameters,
  ExitParameters,
  ImportanceParameters,
  MasteryParameters,
  ParameterSet,
  ReadinessParameters,
  RetentionParameters,
  SchedulingParameters,
} from './parameters/parameterSet.js';

// Explanation
export { REASON_CODES } from './explain/reasonCodes.js';
export type { ReasonCode } from './explain/reasonCodes.js';
export { explained, reason, renderReasonExplanation } from './explain/reason.js';
export type { Explained, Reason, ReasonParams, ReasonParamValue } from './explain/reason.js';

// D-01 retention model
export {
  demonstratedRetention,
  freezeRetentionAtExit,
  initialHalfLifeDays,
  initialRetentionState,
} from './retention/state.js';
export type { RetentionState } from './retention/state.js';
export { predictedRecall } from './retention/recall.js';
export { updateRetention } from './retention/update.js';
export type { RetentionEventSummary, RetentionEvidenceEvent, RetentionUpdate } from './retention/update.js';

// Evidence contracts
export type {
  AnsweredQuestionHistory,
  AssessmentEvidence,
  EvidenceExtractionInput,
  EvidenceProvenance,
  ExtractEvidence,
  LearningUnitEvidence,
  LearningUnitResponseEvidence,
  ResponseEvidence,
  TopicEvidence,
} from './evidence/types.js';
