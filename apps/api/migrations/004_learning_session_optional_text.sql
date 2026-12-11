-- 004: Q-48, the log form's "what was learned" text and "source" are optional (LOG-01 amended).
-- A learning session may be logged with only its topics, units, perceived difficulty and depth; the text columns
-- are null when the student gives nothing. Existing rows keep their values.
ALTER TABLE learning_session ALTER COLUMN what_learned DROP NOT NULL;
ALTER TABLE learning_session ALTER COLUMN source DROP NOT NULL;
