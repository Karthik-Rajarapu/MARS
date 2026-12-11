/**
 * HTTP contracts shared by the MARS API (runtime validation) and web app (types only), D-09.
 * Every request body is closed (`additionalProperties: false`): unknown fields such as a client-claimed
 * `correct` flag are rejected, never ignored.
 */
import { Type, type Static } from 'typebox';

const closed = { additionalProperties: false } as const;

export const LocalDateString = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'A local calendar date (A-01)' });
const Id = Type.String({ minLength: 1, maxLength: 120 });

export const ErrorBody = Type.Object({ error: Type.String(), message: Type.String() });
export type ErrorBody = Static<typeof ErrorBody>;

// ── Configuration and identity ────────────────────────────────────────────────────────────────────

export const PublicConfig = Type.Object({
  environment: Type.String(),
  authMode: Type.Union([Type.Literal('dev'), Type.Literal('oidc')]),
  oidc: Type.Union([Type.Null(), Type.Object({ authority: Type.String(), clientId: Type.String(), scope: Type.String(), audience: Type.String() })]),
  /** True only when the dev-only demo clock route exists (DEMO_CLOCK=enabled, AUTH_MODE=dev); never in production. */
  demoClock: Type.Boolean(),
});
export type PublicConfig = Static<typeof PublicConfig>;

export const DevTokenBody = Type.Object({ subject: Type.String({ pattern: '^[a-z0-9_-]{3,40}$' }) }, closed);
export type DevTokenBody = Static<typeof DevTokenBody>;
export const DevTokenResponse = Type.Object({ accessToken: Type.String() });
export type DevTokenResponse = Static<typeof DevTokenResponse>;

/** Dev-only demo clock (DEMO_CLOCK=enabled, AUTH_MODE=dev, never production): whole days forward only. */
export const DemoClockAdvanceBody = Type.Object({ days: Type.Integer({ minimum: 1, maximum: 30 }) }, closed);
export type DemoClockAdvanceBody = Static<typeof DemoClockAdvanceBody>;
export const DemoClockAdvanceResponse = Type.Object({ now: Type.String(), today: LocalDateString });
export type DemoClockAdvanceResponse = Static<typeof DemoClockAdvanceResponse>;

export const RegisterBody =Type.Object({ timezone: Type.String({ minLength: 1, maxLength: 64 }) }, closed);
export type RegisterBody = Static<typeof RegisterBody>;

export const JourneySummary = Type.Object({
  id: Type.String(),
  examId: Type.String(),
  examName: Type.String(),
  syllabusVersionId: Type.String(),
  attemptOn: LocalDateString,
  startedOn: LocalDateString,
});
export type JourneySummary = Static<typeof JourneySummary>;

export const Me = Type.Object({ userId: Type.String(), timezone: Type.String(), journey: Type.Union([Type.Null(), JourneySummary]) });
export type Me = Static<typeof Me>;

// ── Catalog ───────────────────────────────────────────────────────────────────────────────────────

export const ExamOption = Type.Object({ id: Type.String(), name: Type.String(), syllabusVersionId: Type.String(), syllabusLabel: Type.String() });
export const ExamList = Type.Object({ exams: Type.Array(ExamOption) });
export type ExamList = Static<typeof ExamList>;

export const SyllabusView = Type.Object({
  syllabusVersionId: Type.String(),
  label: Type.String(),
  sourceNote: Type.String(),
  chapters: Type.Array(
    Type.Object({
      id: Type.String(),
      title: Type.String(),
      topics: Type.Array(
        Type.Object({
          id: Type.String(),
          title: Type.String(),
          // Q-39: false when the syllabus version has no L1 question for the unit; it is shown as "questions coming soon" and cannot be logged.
          learningUnits: Type.Array(Type.Object({ id: Type.String(), title: Type.String(), description: Type.String(), loggable: Type.Boolean() })),
        }),
      ),
    }),
  ),
});
export type SyllabusView = Static<typeof SyllabusView>;

export const StartJourneyBody = Type.Object({ examId: Id, attemptOn: LocalDateString }, closed);
export type StartJourneyBody = Static<typeof StartJourneyBody>;

// ── Learning intake (LOG-01, D-25, D-27) ──────────────────────────────────────────────────────────

export const PerceivedDifficulty = Type.Union([Type.Literal('easy'), Type.Literal('medium'), Type.Literal('hard')]);
export const LearningDepth = Type.Union([Type.Literal('overview'), Type.Literal('working'), Type.Literal('deep')]);

export const LogLearningBody = Type.Object(
  {
    topicIds: Type.Array(Id, { minItems: 1, maxItems: 20, uniqueItems: true }),
    learningUnitIds: Type.Array(Id, { minItems: 1, maxItems: 20, uniqueItems: true }),
    // Q-48: both optional (extra context only); when sent they must not be empty.
    whatLearned: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
    source: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    perceivedDifficulty: PerceivedDifficulty,
    depth: LearningDepth,
    notes: Type.Optional(Type.String({ maxLength: 2000 })),
  },
  closed,
);
export type LogLearningBody = Static<typeof LogLearningBody>;

export const LoggedUnitOutcome = Type.Union([Type.Literal('cycle_started'), Type.Literal('relearn_logged'), Type.Literal('recorded_only_exited')]);
export const LogLearningResponse = Type.Object({
  sessionId: Type.String(),
  loggedOn: LocalDateString,
  units: Type.Array(
    Type.Object({ learningUnitId: Type.String(), title: Type.String(), outcome: LoggedUnitOutcome, nextDueOn: Type.Union([Type.Null(), LocalDateString]) }),
  ),
});
export type LogLearningResponse = Static<typeof LogLearningResponse>;

// ── Log suggestions (Q-41) ────────────────────────────────────────────────────────────────────────
/** Free text only ever goes to the suggester; it is never stored or logged. */
export const LogSuggestBody = Type.Object({ text: Type.String({ minLength: 1, maxLength: 500 }) }, closed);
export type LogSuggestBody = Static<typeof LogSuggestBody>;

export const LogSuggestion = Type.Object({
  unitId: Type.String(),
  title: Type.String(),
  chapterTitle: Type.String(),
  /** The unit's topics, ids and titles in matching order; the log command needs the ids. */
  topicIds: Type.Array(Type.String()),
  topicTitles: Type.Array(Type.String()),
  loggable: Type.Boolean(),
  /** Keyword terms that matched; always empty when the source is "gemini". */
  matched: Type.Array(Type.String()),
});
/** Which suggester produced the list: the web shows the privacy notice only for "gemini" (D-18). */
export const LogSuggestSource = Type.Union([Type.Literal('gemini'), Type.Literal('keywords')]);
export const LogSuggestResponse = Type.Object({ source: LogSuggestSource, suggestions: Type.Array(LogSuggestion) });
export type LogSuggestResponse = Static<typeof LogSuggestResponse>;

// ── Dashboard ─────────────────────────────────────────────────────────────────────────────────────

export const NextAction = Type.Object({
  kind: Type.Union([
    Type.Literal('start_journey'),
    Type.Literal('take_primary_quiz'),
    // Today's primary quiz scored below 35%: no retry is offered (D-27 §2); it becomes backlog at midnight (DEBT-01).
    Type.Literal('required_not_cleared'),
    Type.Literal('clear_debt'),
    Type.Literal('log_learning'),
  ]),
  message: Type.String(),
});
export type NextAction = Static<typeof NextAction>;

/** A chapter's readiness components (RDY-03, D-04 §3.4), each in [0, 1]. Coverage is on the chapter itself. */
export const ChapterComponentsView = Type.Object({
  retention: Type.Number(),
  mastery: Type.Number(),
  /** "Quiz accuracy". */
  accuracy: Type.Number(),
  /** PYQ Performance; null when no covered topic of the chapter has official PYQs in the bank (Q-36), never 0%.
   *  'not_answered': the bank has PYQs but this student has answered none in the chapter yet (Q-46); no number. */
  pyq: Type.Union([Type.Null(), Type.Literal('not_answered'), Type.Number()]),
  /** Exam-level performance; null when no covered topic of the chapter has L3/L4 questions in the bank (Q-36), never 0%.
   *  'not_answered': such questions exist but none is answered yet (Q-46); no number. */
  examLevel: Type.Union([Type.Null(), Type.Literal('not_answered'), Type.Number()]),
});
export type ChapterComponentsView = Static<typeof ChapterComponentsView>;

export const ChapterReadinessView = Type.Object({
  chapterId: Type.String(),
  title: Type.String(),
  readiness: Type.Number(),
  coverage: Type.Number(),
  mainWeakness: Type.Union([Type.Null(), Type.String()]),
  /** The core's flag (coverage > 0); false is shown as "not yet assessed", never 0% (RDY-03, D-04 §3.5, DESIGN §4). */
  assessed: Type.Boolean(),
  /** The chapter's visible components (RDY-03, DESIGN §2); null exactly when the chapter is not assessed. */
  components: Type.Union([Type.Null(), ChapterComponentsView]),
});
export type ChapterReadinessView = Static<typeof ChapterReadinessView>;

export const ReadinessView = Type.Union([
  Type.Object({ status: Type.Literal('not_yet_assessed') }),
  Type.Object({ status: Type.Literal('assessed'), overall: Type.Number(), chapters: Type.Array(ChapterReadinessView), reasons: Type.Array(Type.String()) }),
]);
export type ReadinessView = Static<typeof ReadinessView>;

export const UnitView = Type.Object({
  learningUnitId: Type.String(),
  title: Type.String(),
  status: Type.Union([Type.Literal('active'), Type.Literal('exited'), Type.Literal('inactive')]),
  cycle: Type.Integer(),
  anchorOn: LocalDateString,
  nextDueOn: Type.Union([Type.Null(), LocalDateString]),
  masteryLevel: Type.Integer(),
  demonstratedRetention: Type.Union([Type.Null(), Type.Number()]),
});
export type UnitView = Static<typeof UnitView>;

export const Dashboard = Type.Object({
  today: LocalDateString,
  journey: JourneySummary,
  nextAction: NextAction,
  requiredToday: Type.Union([
    Type.Null(),
    Type.Object({ dueLearningUnitIds: Type.Array(Type.String()), resolved: Type.Boolean(), primarySubmitted: Type.Boolean() }),
  ]),
  debt: Type.Object({ outstanding: Type.Integer(), locked: Type.Boolean(), items: Type.Array(Type.Object({ requiredOn: LocalDateString, dueCount: Type.Integer() })) }),
  readiness: ReadinessView,
  units: Type.Array(UnitView),
  /**
   * The next review: tomorrow when today's review is resolved and units were carried forward (Q-51); otherwise the
   * first review strictly after today (overdue or due-today units are never shown as a review of today or earlier).
   */
  nextReviewOn: Type.Union([Type.Null(), LocalDateString]),
});
export type Dashboard = Static<typeof Dashboard>;

// ── Progress (RDY-03, DASH-01) ───────────────────────────────────────────────────────────────────

/** Unit status from stored state only: coming_soon (Q-39), not_started, in_review, locked_in (EXIT-01). */
export const ProgressUnitStatus = Type.Union([
  Type.Literal('coming_soon'),
  Type.Literal('not_started'),
  Type.Literal('in_review'),
  Type.Literal('locked_in'),
]);
export type ProgressUnitStatus = Static<typeof ProgressUnitStatus>;

export const ProgressUnit = Type.Object({
  learningUnitId: Type.String(),
  title: Type.String(),
  status: ProgressUnitStatus,
  /** Present only when in_review. */
  masteryLevel: Type.Union([Type.Null(), Type.Integer()]),
  /** Present only when in_review. */
  nextDueOn: Type.Union([Type.Null(), LocalDateString]),
});
export type ProgressUnit = Static<typeof ProgressUnit>;

export const ProgressTopic = Type.Object({ topicId: Type.String(), title: Type.String(), units: Type.Array(ProgressUnit) });
export type ProgressTopic = Static<typeof ProgressTopic>;

export const ProgressChapter = Type.Object({
  chapterId: Type.String(),
  title: Type.String(),
  /** The chapter's readiness view exactly as on the dashboard; null when the overall readiness is not yet assessed
   *  or the snapshot has no entry for the chapter. */
  readiness: Type.Union([Type.Null(), ChapterReadinessView]),
  /** True when at least one of the chapter's units has been logged (has stored state). */
  started: Type.Boolean(),
  topics: Type.Array(ProgressTopic),
});
export type ProgressChapter = Static<typeof ProgressChapter>;

export const JourneyProgress = Type.Object({
  today: LocalDateString,
  examName: Type.String(),
  attemptOn: LocalDateString,
  daysUntilAttempt: Type.Integer(),
  readiness: Type.Union([
    Type.Object({ status: Type.Literal('not_yet_assessed') }),
    Type.Object({ status: Type.Literal('assessed'), overall: Type.Number() }),
  ]),
  chapters: Type.Array(ProgressChapter),
});
export type JourneyProgress = Static<typeof JourneyProgress>;

// ── Quizzes (D-26) ────────────────────────────────────────────────────────────────────────────────

export const QuizKind = Type.Union([Type.Literal('primary'), Type.Literal('debt_clearing')]);
export type QuizKind = Static<typeof QuizKind>;

export const BuildQuizBody = Type.Object({ kind: QuizKind }, closed);
export type BuildQuizBody = Static<typeof BuildQuizBody>;

export const QuizQuestionView = Type.Object({
  questionId: Type.String(),
  stem: Type.String(),
  options: Type.Array(Type.String()),
  level: Type.Integer(),
  points: Type.Number(),
  sourceLabel: Type.String(),
  reason: Type.String(),
});

export const QuizView = Type.Object({
  quizId: Type.String(),
  kind: QuizKind,
  plannedOn: LocalDateString,
  estimatedSeconds: Type.Integer(),
  submitted: Type.Boolean(),
  questions: Type.Array(QuizQuestionView),
});
export type QuizView = Static<typeof QuizView>;

export const SubmitQuizBody = Type.Object(
  {
    answers: Type.Array(
      Type.Object({ questionId: Id, selectedOption: Type.Union([Type.Null(), Type.Integer({ minimum: 0, maximum: 9 })]) }, closed),
      { minItems: 1, maxItems: 100 },
    ),
  },
  closed,
);
export type SubmitQuizBody = Static<typeof SubmitQuizBody>;

export const QuizResult = Type.Object({
  quizId: Type.String(),
  kind: QuizKind,
  submittedOn: LocalDateString,
  score: Type.Number(),
  pointsEarned: Type.Number(),
  pointsPossible: Type.Number(),
  qualifying: Type.Boolean(),
  cleared: Type.Union([Type.Null(), Type.Literal('required_assessment'), Type.Literal('debt_item')]),
  debtNoEffect: Type.Union([Type.Null(), Type.String()]),
  lockReleased: Type.Boolean(),
  debtOutstanding: Type.Integer(),
  locked: Type.Boolean(),
  questions: Type.Array(Type.Object({ questionId: Type.String(), answered: Type.Boolean(), correct: Type.Boolean(), correctOption: Type.Integer() })),
  units: Type.Array(
    Type.Object({
      learningUnitId: Type.String(),
      title: Type.String(),
      retentionBefore: Type.Union([Type.Null(), Type.Number()]),
      retentionAfter: Type.Union([Type.Null(), Type.Number()]),
      masteryBefore: Type.Integer(),
      masteryAfter: Type.Integer(),
      /** POST-01 "what was retained": this quiz's questions on the unit and how many were answered correctly. Counted from
       * the unit links stored with each response at submission (the quiz's own bank version), never the current bank. */
      questionsAsked: Type.Integer({ minimum: 0 }),
      answeredCorrectly: Type.Integer({ minimum: 0 }),
      status: Type.String(),
      nextDueOn: Type.Union([Type.Null(), LocalDateString]),
      exited: Type.Boolean(),
      reasons: Type.Array(Type.String()),
    }),
  ),
  readiness: Type.Union([Type.Null(), Type.Object({ overall: Type.Union([Type.Null(), Type.Number()]), changedChapterIds: Type.Array(Type.String()), reasons: Type.Array(Type.String()) })]),
});
export type QuizResult = Static<typeof QuizResult>;
