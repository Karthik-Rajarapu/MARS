/**
 * MARS deterministic core — public API (D-22).
 * Milestone 1A: local dates, the versioned parameter set, D-01 retention and D-02 intervals.
 * Milestone 1B: D-03 mastery.
 */
export { InvalidInputError } from './errors.ts';
export {
  addDays,
  daysBetween,
  fromDayNumber,
  minLocalDate,
  parseLocalDate,
  toDayNumber,
  type LocalDate,
} from './time/local-date.ts';
export {
  PARAMETER_SET_V1,
  type IntervalParameters,
  type MasteryParameters,
  type ParameterSet,
  type RetentionParameters,
} from './parameters.ts';
export {
  applyRetentionEvidence,
  createRetentionState,
  initialHalfLifeDays,
  predictedRecall,
  responseWeight,
  validateRetentionState,
  type AttemptKind,
  type EventEvidence,
  type RetentionEvidenceInput,
  type RetentionReason,
  type RetentionReasonCode,
  type RetentionResponse,
  type RetentionState,
  type RetentionStatus,
  type RetentionUpdate,
} from './retention/retention.ts';
export {
  applyAssessmentToSchedule,
  applyRelearnToSchedule,
  applySyllabusRemovalToSchedule,
  createRevisionSchedule,
  normalizeConfidence,
  overdueDays,
  validateRevisionSchedule,
  type IntervalComputation,
  type LadderStage,
  type RevisionSchedule,
  type ScheduleAssessmentInput,
  type ScheduleReason,
  type ScheduleReasonCode,
  type ScheduleStatus,
  type ScheduleUpdate,
} from './scheduling/interval.ts';
export {
  applyMasteryEvidence,
  createMasteryState,
  levelWindowStats,
  masteryEvidenceWeight,
  masteryScore,
  targetLevel,
  validateMasteryState,
  type LevelWindowStats,
  type MasteryEvidenceInput,
  type MasteryLevel,
  type MasteryReason,
  type MasteryReasonCode,
  type MasteryRegression,
  type MasteryResponse,
  type MasteryState,
  type MasteryStatus,
  type MasteryUpdate,
  type MasteryWindowEntry,
  type QuestionLevel,
  type QuestionSource,
} from './mastery/mastery.ts';
