-- 002: reference data, append-only facts and versioned derived state (D-09 §3.1).

-- ── Reference data (loaded by the ingestion command; immutable per version) ──────────────────────
CREATE TABLE exam (
  id text PRIMARY KEY,
  name text NOT NULL,
  authority text NOT NULL,
  active_syllabus_version_id text NOT NULL
);

CREATE TABLE syllabus_version (
  id text PRIMARY KEY,
  exam_id text NOT NULL REFERENCES exam (id) DEFERRABLE INITIALLY DEFERRED,
  label text NOT NULL,
  effective_on date NOT NULL,
  source_note text NOT NULL,
  content_hash text NOT NULL
);

CREATE TABLE chapter (
  id text PRIMARY KEY,
  syllabus_version_id text NOT NULL REFERENCES syllabus_version (id),
  title text NOT NULL,
  ord integer NOT NULL,
  first_appeared_on date NOT NULL
);

CREATE TABLE topic (
  id text PRIMARY KEY,
  chapter_id text NOT NULL REFERENCES chapter (id),
  syllabus_version_id text NOT NULL REFERENCES syllabus_version (id),
  title text NOT NULL,
  ord integer NOT NULL,
  first_appeared_on date NOT NULL
);

CREATE TABLE learning_unit (
  id text PRIMARY KEY,
  syllabus_version_id text NOT NULL REFERENCES syllabus_version (id),
  title text NOT NULL,
  description text NOT NULL,
  ord integer NOT NULL
);

CREATE TABLE learning_unit_topic (
  learning_unit_id text NOT NULL REFERENCES learning_unit (id),
  topic_id text NOT NULL REFERENCES topic (id),
  PRIMARY KEY (learning_unit_id, topic_id)
);

CREATE TABLE question_source (
  id text PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('official_pyq', 'trusted_database', 'practice_material')),
  name text NOT NULL,
  authority text NOT NULL,
  ai_generated boolean NOT NULL,
  note text NOT NULL
);

CREATE TABLE question (
  id text PRIMARY KEY,
  syllabus_version_id text NOT NULL REFERENCES syllabus_version (id),
  source_id text NOT NULL REFERENCES question_source (id),
  stem text NOT NULL,
  options jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 10),
  answer_option integer NOT NULL CHECK (answer_option >= 0 AND answer_option < jsonb_array_length(options)),
  level integer NOT NULL CHECK (level BETWEEN 1 AND 4),
  exam_equivalent boolean NOT NULL,
  is_official_pyq boolean NOT NULL,
  difficulty double precision CHECK (difficulty IS NULL OR (difficulty >= 0 AND difficulty <= 1)),
  duration_seconds integer NOT NULL CHECK (duration_seconds > 0),
  points double precision NOT NULL CHECK (points > 0),
  ord integer NOT NULL
);

CREATE TABLE question_learning_unit (
  question_id text NOT NULL REFERENCES question (id),
  learning_unit_id text NOT NULL REFERENCES learning_unit (id),
  PRIMARY KEY (question_id, learning_unit_id)
);
CREATE INDEX question_learning_unit_by_unit ON question_learning_unit (learning_unit_id);

-- QS-02/QS-03: a question is an official PYQ only when its source is an official PYQ source.
CREATE FUNCTION check_pyq_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_official_pyq AND (SELECT type FROM question_source WHERE id = NEW.source_id) <> 'official_pyq' THEN
    RAISE EXCEPTION 'question % is labelled as an official PYQ but its source is not an official PYQ source', NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER question_pyq_source BEFORE INSERT OR UPDATE ON question FOR EACH ROW EXECUTE FUNCTION check_pyq_source();

-- ── Facts ────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE journey (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app_user (id),
  exam_id text NOT NULL REFERENCES exam (id),
  syllabus_version_id text NOT NULL REFERENCES syllabus_version (id),
  attempt_on date NOT NULL,
  started_on date NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'ended')),
  next_event_seq integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- MODE-02: at most one active journey per student.
CREATE UNIQUE INDEX journey_one_active_per_user ON journey (user_id) WHERE status = 'active';

CREATE TABLE learning_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES journey (id),
  user_id uuid NOT NULL REFERENCES app_user (id),
  event_seq integer NOT NULL,
  logged_on date NOT NULL,
  logged_at timestamptz NOT NULL,
  topic_ids text[] NOT NULL,
  learning_unit_ids text[] NOT NULL,
  what_learned text NOT NULL,
  source text NOT NULL,
  perceived_difficulty text NOT NULL CHECK (perceived_difficulty IN ('easy', 'medium', 'hard')),
  depth text NOT NULL CHECK (depth IN ('overview', 'working', 'deep')),
  notes text,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  outcomes jsonb NOT NULL,
  UNIQUE (user_id, idempotency_key),
  UNIQUE (journey_id, event_seq)
);

CREATE TABLE quiz (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES journey (id),
  user_id uuid NOT NULL REFERENCES app_user (id),
  kind text NOT NULL CHECK (kind IN ('primary', 'debt_clearing')),
  planned_on date NOT NULL,
  issued_for jsonb NOT NULL,
  questions jsonb NOT NULL,
  estimated_seconds integer NOT NULL,
  selection_version text NOT NULL,
  parameter_set_version text NOT NULL,
  engine_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quiz_by_journey_day ON quiz (journey_id, planned_on);

CREATE TABLE quiz_submission (
  quiz_id uuid PRIMARY KEY REFERENCES quiz (id),
  journey_id uuid NOT NULL REFERENCES journey (id),
  user_id uuid NOT NULL REFERENCES app_user (id),
  event_seq integer NOT NULL,
  submitted_on date NOT NULL,
  submitted_at timestamptz NOT NULL,
  request_hash text NOT NULL,
  score double precision NOT NULL,
  points_earned double precision NOT NULL,
  points_possible double precision NOT NULL,
  qualifying boolean NOT NULL,
  result jsonb NOT NULL,
  UNIQUE (journey_id, event_seq)
);

CREATE TABLE quiz_response (
  quiz_id uuid NOT NULL REFERENCES quiz_submission (quiz_id),
  question_id text NOT NULL REFERENCES question (id),
  journey_id uuid NOT NULL REFERENCES journey (id),
  user_id uuid NOT NULL REFERENCES app_user (id),
  event_seq integer NOT NULL,
  ord integer NOT NULL,
  selected_option integer,
  answered boolean NOT NULL,
  correct boolean NOT NULL,
  points_earned double precision NOT NULL,
  points_possible double precision NOT NULL,
  level integer NOT NULL,
  source text NOT NULL CHECK (source IN ('official_pyq', 'trusted', 'practice')),
  exam_equivalent boolean NOT NULL,
  difficulty double precision,
  learning_unit_ids text[] NOT NULL,
  topic_ids text[] NOT NULL,
  first_time boolean NOT NULL,
  PRIMARY KEY (quiz_id, question_id)
);
CREATE INDEX quiz_response_by_journey ON quiz_response (journey_id, event_seq, ord);

-- Day ledger: each local day is opened once (its start-of-day required assessment) and closed once.
CREATE TABLE day_ledger (
  journey_id uuid NOT NULL REFERENCES journey (id),
  local_date date NOT NULL,
  required_lu_ids text[],
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  PRIMARY KEY (journey_id, local_date)
);

-- ── Derived state ────────────────────────────────────────────────────────────────────────────────
CREATE TABLE lu_state (
  journey_id uuid NOT NULL REFERENCES journey (id),
  learning_unit_id text NOT NULL REFERENCES learning_unit (id),
  state jsonb NOT NULL,
  parameter_set_version text NOT NULL,
  engine_version text NOT NULL,
  as_of_event_seq integer NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (journey_id, learning_unit_id)
);

CREATE TABLE debt_state (
  journey_id uuid PRIMARY KEY REFERENCES journey (id),
  state jsonb NOT NULL,
  parameter_set_version text NOT NULL,
  engine_version text NOT NULL,
  as_of_event_seq integer NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE readiness_snapshot (
  journey_id uuid NOT NULL REFERENCES journey (id),
  event_seq integer NOT NULL,
  trigger text NOT NULL,
  snapshot jsonb NOT NULL,
  parameter_set_version text NOT NULL,
  engine_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (journey_id, event_seq)
);

-- ── Append-only enforcement (A-08, TECHNICAL_ARCHITECTURE §4.2) ──────────────────────────────────
CREATE FUNCTION forbid_fact_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END $$;

CREATE TRIGGER learning_session_append_only BEFORE UPDATE OR DELETE ON learning_session FOR EACH ROW EXECUTE FUNCTION forbid_fact_mutation();
CREATE TRIGGER quiz_append_only BEFORE UPDATE OR DELETE ON quiz FOR EACH ROW EXECUTE FUNCTION forbid_fact_mutation();
CREATE TRIGGER quiz_submission_append_only BEFORE UPDATE OR DELETE ON quiz_submission FOR EACH ROW EXECUTE FUNCTION forbid_fact_mutation();
CREATE TRIGGER quiz_response_append_only BEFORE UPDATE OR DELETE ON quiz_response FOR EACH ROW EXECUTE FUNCTION forbid_fact_mutation();
CREATE TRIGGER readiness_snapshot_append_only BEFORE UPDATE OR DELETE ON readiness_snapshot FOR EACH ROW EXECUTE FUNCTION forbid_fact_mutation();

-- A day-ledger row may only receive its one-time closing stamp.
CREATE FUNCTION day_ledger_close_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'day_ledger is append-only';
  END IF;
  IF OLD.closed_at IS NOT NULL OR NEW.closed_at IS NULL
     OR NEW.journey_id <> OLD.journey_id OR NEW.local_date <> OLD.local_date
     OR NEW.required_lu_ids IS DISTINCT FROM OLD.required_lu_ids OR NEW.opened_at <> OLD.opened_at THEN
    RAISE EXCEPTION 'day_ledger rows can only be closed once';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER day_ledger_close_once BEFORE UPDATE OR DELETE ON day_ledger FOR EACH ROW EXECUTE FUNCTION day_ledger_close_only();
