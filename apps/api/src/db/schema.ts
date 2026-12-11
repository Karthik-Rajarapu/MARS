/**
 * Kysely table types. They mirror `migrations/*.sql` exactly (D-09 §3.1):
 * reference data, append-only facts and versioned derived state.
 * JSON columns are written as JSON text and read back parsed.
 */
import type { ColumnType, Generated } from 'kysely';

type Json = ColumnType<unknown, string, string>;
type CreatedAt = ColumnType<Date, never, never>;

export interface Database {
  app_user: AppUserTable;
  exam: ExamTable;
  syllabus_version: SyllabusVersionTable;
  chapter: ChapterTable;
  topic: TopicTable;
  learning_unit: LearningUnitTable;
  learning_unit_topic: LearningUnitTopicTable;
  question_source: QuestionSourceTable;
  question: QuestionTable;
  question_learning_unit: QuestionLearningUnitTable;
  journey: JourneyTable;
  learning_session: LearningSessionTable;
  quiz: QuizTable;
  quiz_submission: QuizSubmissionTable;
  quiz_response: QuizResponseTable;
  day_ledger: DayLedgerTable;
  lu_state: LuStateTable;
  debt_state: DebtStateTable;
  readiness_snapshot: ReadinessSnapshotTable;
}

// ── Identity ──────────────────────────────────────────────────────────────────────────────────────
export interface AppUserTable {
  id: Generated<string>;
  oidc_issuer: string;
  oidc_subject: string;
  timezone: string;
  created_at: CreatedAt;
}

// ── Reference data (immutable once loaded) ────────────────────────────────────────────────────────
export interface ExamTable {
  id: string;
  name: string;
  authority: string;
  active_syllabus_version_id: string;
}
export interface SyllabusVersionTable {
  id: string;
  exam_id: string;
  label: string;
  effective_on: string;
  source_note: string;
  content_hash: string;
}
export interface ChapterTable {
  id: string;
  syllabus_version_id: string;
  title: string;
  ord: number;
  first_appeared_on: string;
}
export interface TopicTable {
  id: string;
  chapter_id: string;
  syllabus_version_id: string;
  title: string;
  ord: number;
  first_appeared_on: string;
}
export interface LearningUnitTable {
  id: string;
  syllabus_version_id: string;
  title: string;
  description: string;
  ord: number;
}
export interface LearningUnitTopicTable {
  learning_unit_id: string;
  topic_id: string;
}
export interface QuestionSourceTable {
  id: string;
  type: 'official_pyq' | 'trusted_database' | 'practice_material';
  name: string;
  authority: string;
  ai_generated: boolean;
  note: string;
}
export interface QuestionTable {
  id: string;
  syllabus_version_id: string;
  source_id: string;
  stem: string;
  options: Json;
  answer_option: number;
  level: number;
  exam_equivalent: boolean;
  is_official_pyq: boolean;
  difficulty: number | null;
  duration_seconds: number;
  points: number;
  ord: number;
}
export interface QuestionLearningUnitTable {
  question_id: string;
  learning_unit_id: string;
}

// ── Facts (append-only) ───────────────────────────────────────────────────────────────────────────
export interface JourneyTable {
  id: Generated<string>;
  user_id: string;
  exam_id: string;
  syllabus_version_id: string;
  attempt_on: string;
  started_on: string;
  status: 'active' | 'ended';
  next_event_seq: Generated<number>;
  created_at: CreatedAt;
}
export interface LearningSessionTable {
  id: Generated<string>;
  journey_id: string;
  user_id: string;
  event_seq: number;
  logged_on: string;
  logged_at: Date;
  topic_ids: string[];
  learning_unit_ids: string[];
  what_learned: string | null;
  source: string | null;
  perceived_difficulty: string;
  depth: string;
  notes: string | null;
  idempotency_key: string;
  request_hash: string;
  outcomes: Json;
}
export interface QuizTable {
  id: Generated<string>;
  journey_id: string;
  user_id: string;
  kind: 'primary' | 'debt_clearing';
  planned_on: string;
  issued_for: Json;
  questions: Json;
  estimated_seconds: number;
  selection_version: string;
  parameter_set_version: string;
  engine_version: string;
  created_at: CreatedAt;
}
export interface QuizSubmissionTable {
  quiz_id: string;
  journey_id: string;
  user_id: string;
  event_seq: number;
  submitted_on: string;
  submitted_at: Date;
  request_hash: string;
  score: number;
  points_earned: number;
  points_possible: number;
  qualifying: boolean;
  result: Json;
}
export interface QuizResponseTable {
  quiz_id: string;
  question_id: string;
  journey_id: string;
  user_id: string;
  event_seq: number;
  ord: number;
  selected_option: number | null;
  answered: boolean;
  correct: boolean;
  points_earned: number;
  points_possible: number;
  level: number;
  source: 'official_pyq' | 'trusted' | 'practice';
  exam_equivalent: boolean;
  difficulty: number | null;
  learning_unit_ids: string[];
  topic_ids: string[];
  first_time: boolean;
}
export interface DayLedgerTable {
  journey_id: string;
  local_date: string;
  required_lu_ids: string[] | null;
  opened_at: Date;
  closed_at: Date | null;
}

// ── Derived state (versioned, rebuildable from facts) ─────────────────────────────────────────────
export interface LuStateTable {
  journey_id: string;
  learning_unit_id: string;
  state: Json;
  parameter_set_version: string;
  engine_version: string;
  as_of_event_seq: number;
  updated_at: Date;
}
export interface DebtStateTable {
  journey_id: string;
  state: Json;
  parameter_set_version: string;
  engine_version: string;
  as_of_event_seq: number;
  updated_at: Date;
}
export interface ReadinessSnapshotTable {
  journey_id: string;
  event_seq: number;
  trigger: string;
  snapshot: Json;
  parameter_set_version: string;
  engine_version: string;
  created_at: CreatedAt;
}
