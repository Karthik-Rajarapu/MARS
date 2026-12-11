/**
 * Student commands (D-09 §3.2). Each runs in one PostgreSQL transaction that first locks the student's active
 * journey row, so one student's commands apply strictly one at a time, then catches up the day ledger, then
 * runs the engine (which calls @mars/core) and persists the results. Any failure rolls everything back.
 */
import { createHash } from 'node:crypto';
import { daysBetween, ENGINE_VERSION, parseLocalDate, type AttemptTarget, type LocalDate, type LuState } from '@mars/core';
import type {
  Dashboard,
  JourneySummary,
  LogLearningBody,
  LogLearningResponse,
  LogSuggestResponse,
  NextAction,
  QuizResult,
  QuizView,
  ReadinessView,
  StartJourneyBody,
  SubmitQuizBody,
  SyllabusView,
} from '@mars/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { AppDeps } from '../app.ts';
import type { Database } from '../db/schema.ts';
import { AppError, badRequest, conflict, notFound } from '../http/errors.ts';
import type { Student } from '../routes/identity.ts';
import { ATTEMPT_HORIZON_YEARS, latestAttemptOn, localDateOf } from '../time.ts';
import { loadCatalog, type Catalog } from './catalog.ts';
import { applyLog, applySubmission, catchUp, PARAMS, type JourneyState, type PresentedResponse, type QuizKindName } from './engine.ts';
import { findActiveJourney, toJourneySummary, type JourneyRow } from './journeys.ts';
import { deriveNextAction, reviewOutlook } from './next-action.ts';
import { answeredTopics, chapterComponentsView, visibleReasonCodes } from './readiness-view.ts';
import { countsFor, lacksUnitCounts, unitAnswerCounts, withUnitCounts } from './result-counts.ts';
import { keywordLogSuggester, loadKeywords, suggestUnits } from './suggest.ts';
import { selectQuestions, SELECTION_VERSION, type SelectedQuestion } from './selection.ts';
import { loadState, persistDayChanges, persistDebt, persistLus, persistSnapshot } from './store.ts';

export function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export interface JourneyContext {
  readonly trx: Transaction<Database>;
  readonly journey: JourneyRow;
  readonly student: Student;
  readonly today: LocalDate;
  readonly now: Date;
  readonly catalog: Catalog;
  readonly state: JourneyState;
  /** The last event sequence number used (0 before the first event). */
  lastSeq: number;
}

/** Allocates the next per-journey event sequence number (TECHNICAL_ARCHITECTURE §4.4). */
async function nextSeq(ctx: JourneyContext): Promise<number> {
  ctx.lastSeq += 1;
  await ctx.trx.updateTable('journey').set({ next_event_seq: ctx.lastSeq + 1 }).where('id', '=', ctx.journey.id).execute();
  return ctx.lastSeq;
}

export async function withJourney<T>(deps: AppDeps, student: Student, fn: (ctx: JourneyContext) => Promise<T>): Promise<T> {
  const db = deps.database.db;
  return db.transaction().execute(async (trx) => {
    // The per-student serialization point (D-09 §3.2).
    const locked = await trx
      .selectFrom('journey')
      .select(['id', 'next_event_seq'])
      .where('user_id', '=', student.id)
      .where('status', '=', 'active')
      .forUpdate()
      .executeTakeFirst();
    if (locked === undefined) throw new AppError(404, 'no_active_journey', 'Start an exam journey first');
    const journey = (await findActiveJourney(trx, student.id))!;
    const now = deps.clock();
    const today = localDateOf(now, student.timezone);
    const catalog = await loadCatalog(db, journey.syllabus_version_id);
    const state = await loadState(trx, journey.id, parseLocalDate(journey.started_on));
    const ctx: JourneyContext = { trx, journey, student, today, now, catalog, state, lastSeq: locked.next_event_seq - 1 };

    const days = catchUp(state, today);
    if (days.opened.length > 0 || days.closed.length > 0) {
      await persistDayChanges(trx, journey.id, days, now);
      if (days.closed.length > 0) await persistDebt(trx, journey.id, state.debt, ctx.lastSeq, now);
    }
    return fn(ctx);
  });
}

// ── Journeys and catalog ────────────────────────────────────────────────────────────────────────────

export async function listExams(db: Kysely<Database>) {
  const rows = await db
    .selectFrom('exam')
    .innerJoin('syllabus_version', 'syllabus_version.id', 'exam.active_syllabus_version_id')
    .select(['exam.id', 'exam.name', 'syllabus_version.id as syllabus_version_id', 'syllabus_version.label'])
    .orderBy('exam.name')
    .execute();
  return { exams: rows.map((r) => ({ id: r.id, name: r.name, syllabusVersionId: r.syllabus_version_id, syllabusLabel: r.label })) };
}

export async function startJourney(deps: AppDeps, student: Student, body: StartJourneyBody): Promise<JourneySummary> {
  const db = deps.database.db;
  const exam = await db.selectFrom('exam').select(['id', 'active_syllabus_version_id']).where('id', '=', body.examId).executeTakeFirst();
  if (exam === undefined) throw notFound('Exam');
  const today = localDateOf(deps.clock(), student.timezone);
  let attemptOn: LocalDate;
  try {
    attemptOn = parseLocalDate(body.attemptOn);
  } catch {
    throw badRequest('invalid_date', 'attemptOn must be a valid date');
  }
  if (daysBetween(today, attemptOn) <= 0) throw badRequest('attempt_date_not_in_future', 'The exam attempt date must be after today');
  // Q-53: an exam date more than ATTEMPT_HORIZON_YEARS away is almost certainly a mistyped year.
  if (daysBetween(latestAttemptOn(today), attemptOn) > 0) {
    throw badRequest('attempt_date_too_far', `The exam attempt date must be within ${ATTEMPT_HORIZON_YEARS} years of today (on or before ${latestAttemptOn(today)})`);
  }
  try {
    await db
      .insertInto('journey')
      .values({ user_id: student.id, exam_id: exam.id, syllabus_version_id: exam.active_syllabus_version_id, attempt_on: attemptOn, started_on: today, status: 'active' })
      .execute();
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw conflict('journey_exists', 'You already have an active exam journey (MODE-02)');
    throw error;
  }
  return toJourneySummary((await findActiveJourney(db, student.id))!);
}

export async function syllabusView(deps: AppDeps, student: Student): Promise<SyllabusView> {
  const journey = await findActiveJourney(deps.database.db, student.id);
  if (journey === null) throw new AppError(404, 'no_active_journey', 'Start an exam journey first');
  const catalog = await loadCatalog(deps.database.db, journey.syllabus_version_id);
  const units = [...catalog.units.values()];
  return {
    syllabusVersionId: catalog.syllabusVersionId,
    label: catalog.label,
    sourceNote: catalog.sourceNote,
    chapters: catalog.chapters.map((c) => ({
      id: c.id,
      title: c.title,
      topics: c.topics.map((t) => ({
        id: t.id,
        title: t.title,
        learningUnits: units.filter((u) => u.topicIds.includes(t.id)).map((u) => ({ id: u.id, title: u.title, description: u.description, loggable: u.loggable })),
      })),
    })),
  };
}

/**
 * Q-41: read-only suggestions for the log form, from the configured suggester (keywords, or Gemini with keyword
 * fallback). Writes nothing; the text is never stored, logged or put in an error, and suggestions decide nothing (LOG-04).
 */
const defaultSuggester = keywordLogSuggester();
export async function suggestLog(deps: AppDeps, student: Student, text: string): Promise<LogSuggestResponse> {
  if (text.trim() === '') throw badRequest('invalid_request', 'Describe what you studied');
  const journey = await findActiveJourney(deps.database.db, student.id);
  if (journey === null) throw new AppError(404, 'no_active_journey', 'Start an exam journey first');
  const catalog = await loadCatalog(deps.database.db, journey.syllabus_version_id);
  const keywords = await loadKeywords(journey.syllabus_version_id);
  const { source, suggestions } = await (deps.suggester ?? defaultSuggester).suggest(text, suggestUnits(catalog), keywords);
  return { source, suggestions };
}

// ── Learning intake (LOG-01…05, D-25) ─────────────────────────────────────────────────────────────

export async function logLearning(ctx: JourneyContext, body: LogLearningBody, idempotencyKey: string): Promise<LogLearningResponse> {
  const hash = requestHash(body);
  const previous = await ctx.trx
    .selectFrom('learning_session')
    .select(['id', 'logged_on', 'request_hash', 'outcomes'])
    .where('user_id', '=', ctx.student.id)
    .where('idempotency_key', '=', idempotencyKey)
    .executeTakeFirst();
  if (previous !== undefined) {
    if (previous.request_hash !== hash) throw conflict('idempotency_key_reused', 'This Idempotency-Key was already used for a different request');
    return { sessionId: previous.id, loggedOn: previous.logged_on, units: previous.outcomes as LogLearningResponse['units'] };
  }

  // LOG-05, DEBT-04: the lock blocks new Exam Prep logging only.
  if (ctx.state.debt.locked) throw new AppError(423, 'debt_lock', 'Logging is paused until you complete a qualifying quiz (DEBT-05)');

  // D-25 / LOG-03: a bounded choice among the curated LUs of the selected topics.
  for (const topicId of body.topicIds) if (!ctx.catalog.topicTitles.has(topicId)) throw badRequest('unknown_topic', `Unknown topic ${topicId}`);
  for (const luId of body.learningUnitIds) {
    const unit = ctx.catalog.units.get(luId);
    if (unit === undefined) throw badRequest('unknown_learning_unit', `Unknown learning unit ${luId}`);
    if (!unit.topicIds.some((t) => body.topicIds.includes(t))) throw badRequest('unit_not_in_topics', `${unit.title} is not part of the selected topics`);
    // Q-39 (D-25 §2): a unit without L1 questions would start a cycle whose Day-1 review can never be built.
    // Rejected before anything is written; the message names the unit so the student knows which one to remove.
    if (!unit.loggable) throw new AppError(422, 'unit_not_loggable', `${unit.title} can't be logged yet: questions coming soon. Remove it and log the rest.`);
  }

  const seq = await nextSeq(ctx);
  const outcomes = applyLog(ctx.state, body.learningUnitIds, ctx.today);
  const changed = outcomes.filter((o) => o.outcome !== 'recorded_only_exited').map((o) => o.luId);
  await persistLus(ctx.trx, ctx.journey.id, ctx.state, changed, seq, ctx.now);
  const units = outcomes.map((o) => ({
    learningUnitId: o.luId,
    title: ctx.catalog.units.get(o.luId)!.title,
    outcome: o.outcome,
    nextDueOn: ctx.state.lus.get(o.luId)?.schedule.nextDueOn ?? null,
  }));
  const inserted = await ctx.trx
    .insertInto('learning_session')
    .values({
      journey_id: ctx.journey.id,
      user_id: ctx.student.id,
      event_seq: seq,
      logged_on: ctx.today,
      logged_at: ctx.now,
      topic_ids: [...body.topicIds],
      learning_unit_ids: [...body.learningUnitIds],
      what_learned: body.whatLearned ?? null, // Q-48: optional
      source: body.source ?? null, // Q-48: optional
      perceived_difficulty: body.perceivedDifficulty,
      depth: body.depth,
      notes: body.notes ?? null,
      idempotency_key: idempotencyKey,
      request_hash: hash,
      outcomes: JSON.stringify(units),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { sessionId: inserted.id, loggedOn: ctx.today, units };
}

// ── Quizzes (D-26) ────────────────────────────────────────────────────────────────────────────────

interface StoredQuiz {
  readonly id: string;
  readonly kind: QuizKindName;
  readonly planned_on: string;
  readonly issued_for: unknown;
  readonly questions: unknown;
  readonly estimated_seconds: number;
}

async function findQuiz(ctx: JourneyContext, quizId: string): Promise<StoredQuiz> {
  if (!/^[0-9a-f-]{36}$/i.test(quizId)) throw notFound('Quiz');
  const quiz = await ctx.trx
    .selectFrom('quiz')
    .select(['id', 'kind', 'planned_on', 'issued_for', 'questions', 'estimated_seconds'])
    .where('id', '=', quizId)
    .where('user_id', '=', ctx.student.id) // server-side ownership: another student's quiz is "not found"
    .where('journey_id', '=', ctx.journey.id)
    .executeTakeFirst();
  if (quiz === undefined) throw notFound('Quiz');
  return quiz;
}

function reasonText(ctx: JourneyContext, kind: QuizKindName, s: SelectedQuestion, issuedFor: AttemptTarget | null): string {
  const title = ctx.catalog.units.get(s.luId)?.title ?? s.luId;
  if (kind === 'debt_clearing' && issuedFor?.kind === 'debt_item') return `Backlog from ${issuedFor.requiredOn}: ${title} (target L${s.targetLevel})`;
  return `Review of ${title}, due ${s.dueOn ?? 'now'} (target L${s.targetLevel})`;
}

function toQuizView(ctx: JourneyContext, quiz: StoredQuiz, submitted: boolean): QuizView {
  const selected = quiz.questions as SelectedQuestion[];
  const issuedFor = quiz.issued_for as AttemptTarget | null;
  return {
    quizId: quiz.id,
    kind: quiz.kind,
    plannedOn: quiz.planned_on,
    estimatedSeconds: quiz.estimated_seconds,
    submitted,
    questions: selected.map((s) => {
      const q = ctx.catalog.questions.get(s.questionId)!;
      // The answer key never leaves the server before submission.
      return { questionId: q.id, stem: q.stem, options: [...q.options], level: q.level, points: q.points, sourceLabel: q.sourceLabel, reason: reasonText(ctx, quiz.kind, s, issuedFor) };
    }),
  };
}

/**
 * Whether today's primary quiz was submitted. A primary quiz belongs to the day it was built (D-26 §2, as amended
 * for M0): yesterday's quiz submitted after midnight is yesterday's, and does not take today's place.
 */
async function primarySubmittedForToday(ctx: JourneyContext): Promise<boolean> {
  const row = await ctx.trx
    .selectFrom('quiz_submission')
    .innerJoin('quiz', 'quiz.id', 'quiz_submission.quiz_id')
    .select('quiz.id')
    .where('quiz_submission.journey_id', '=', ctx.journey.id)
    .where('quiz.kind', '=', 'primary')
    .where('quiz.planned_on', '=', ctx.today)
    .executeTakeFirst();
  return row !== undefined;
}

export async function buildQuiz(ctx: JourneyContext, kind: QuizKindName): Promise<QuizView> {
  const open = await ctx.trx
    .selectFrom('quiz')
    .leftJoin('quiz_submission', 'quiz_submission.quiz_id', 'quiz.id')
    .select(['quiz.id', 'quiz.kind', 'quiz.planned_on', 'quiz.issued_for', 'quiz.questions', 'quiz.estimated_seconds'])
    .where('quiz.journey_id', '=', ctx.journey.id)
    .where('quiz.kind', '=', kind)
    .where('quiz.planned_on', '=', ctx.today)
    .where('quiz_submission.quiz_id', 'is', null)
    .executeTakeFirst();
  if (open !== undefined) return toQuizView(ctx, open, false); // at most one open quiz per kind per day (D-26 §2)

  const { state } = ctx;
  const active = (luId: string): LuState | null => {
    const s = state.lus.get(luId);
    return s !== undefined && s.schedule.status === 'active' ? s : null;
  };
  let eligible: string[];
  let issuedFor: AttemptTarget;
  if (kind === 'primary') {
    const required = state.ledger.get(ctx.today)?.required ?? null;
    if (required === null) throw conflict('nothing_due', 'No review is due today');
    if (state.debt.requiredResolvedOn === ctx.today) throw conflict('already_resolved', "Today's review is already complete");
    if (await primarySubmittedForToday(ctx)) throw conflict('primary_already_submitted', "Today's quiz was already submitted; retries are not offered (D-27)");
    // D-26: today's required LUs that are still active, plus any other active LU now due.
    const due = [...state.lus.entries()].filter(([, s]) => s.schedule.status === 'active' && s.schedule.nextDueOn !== null && daysBetween(s.schedule.nextDueOn, ctx.today) >= 0).map(([id]) => id);
    eligible = [...new Set([...required.filter((id) => active(id) !== null), ...due])];
    issuedFor = { kind: 'required_assessment' };
  } else {
    const oldest = state.debt.items[0];
    if (oldest === undefined) throw conflict('no_debt', 'There is no backlog to clear');
    eligible = oldest.dueLuIds.filter((id) => active(id) !== null);
    issuedFor = { kind: 'debt_item', requiredOn: oldest.requiredOn };
  }
  if (eligible.length === 0) throw conflict('nothing_eligible', 'None of these learning units is in the active review cycle');

  const selection = selectQuestions(
    eligible.map((luId) => {
      const s = state.lus.get(luId)!;
      return { luId, nextDueOn: s.schedule.nextDueOn, masteryLevel: s.mastery.level, anchorOn: s.schedule.anchorOn };
    }),
    ctx.catalog.questionsByUnit,
    state.answered,
    ctx.today,
  );
  // QS-04: never padded; with no questions there is no quiz.
  if (selection.questions.length === 0) throw conflict('no_questions', 'There are no questions for these learning units yet');
  const inserted = await ctx.trx
    .insertInto('quiz')
    .values({
      journey_id: ctx.journey.id,
      user_id: ctx.student.id,
      kind,
      planned_on: ctx.today,
      issued_for: JSON.stringify(issuedFor),
      questions: JSON.stringify(selection.questions),
      estimated_seconds: selection.estimatedSeconds,
      selection_version: SELECTION_VERSION,
      parameter_set_version: PARAMS.version,
      engine_version: ENGINE_VERSION,
    })
    .returning(['id', 'kind', 'planned_on', 'issued_for', 'questions', 'estimated_seconds'])
    .executeTakeFirstOrThrow();
  return toQuizView(ctx, inserted, false);
}

export async function getQuiz(ctx: JourneyContext, quizId: string): Promise<QuizView> {
  const quiz = await findQuiz(ctx, quizId);
  const submitted = await ctx.trx.selectFrom('quiz_submission').select('quiz_id').where('quiz_id', '=', quiz.id).executeTakeFirst();
  return toQuizView(ctx, quiz, submitted !== undefined);
}

export async function getResult(ctx: JourneyContext, quizId: string): Promise<QuizResult> {
  const quiz = await findQuiz(ctx, quizId);
  const row = await ctx.trx.selectFrom('quiz_submission').select('result').where('quiz_id', '=', quiz.id).executeTakeFirst();
  if (row === undefined) throw notFound('Result');
  return servedResult(ctx, quiz.id, row.result as QuizResult);
}

/**
 * A stored result as served, by GET /result and by an idempotent retry alike. Results stored before the per-unit
 * counts existed get them from the quiz's stored responses, whose unit links are those of the bank version the quiz
 * was built from (POST-01); nothing else changes.
 */
async function servedResult(ctx: JourneyContext, quizId: string, stored: QuizResult): Promise<QuizResult> {
  if (!lacksUnitCounts(stored)) return stored;
  const rows = await ctx.trx.selectFrom('quiz_response').select(['learning_unit_ids', 'correct']).where('quiz_id', '=', quizId).execute();
  return withUnitCounts(stored, unitAnswerCounts(rows.map((r) => ({ luIds: r.learning_unit_ids, correct: r.correct }))));
}

export async function submitQuiz(ctx: JourneyContext, quizId: string, body: SubmitQuizBody, faultAfterCore?: () => void): Promise<QuizResult> {
  const quiz = await findQuiz(ctx, quizId);
  const hash = requestHash(body);
  const existing = await ctx.trx.selectFrom('quiz_submission').select(['request_hash', 'result']).where('quiz_id', '=', quiz.id).executeTakeFirst();
  if (existing !== undefined) {
    // Idempotent: the same submission returns the stored result; a different one is refused (D-09 §3.4).
    if (existing.request_hash !== hash) throw conflict('already_submitted', 'This quiz was already submitted');
    return servedResult(ctx, quiz.id, existing.result as QuizResult);
  }

  const selected = quiz.questions as SelectedQuestion[];
  const answers = new Map<string, number | null>();
  for (const a of body.answers) {
    if (answers.has(a.questionId)) throw badRequest('duplicate_answer', `Question ${a.questionId} is answered twice`);
    answers.set(a.questionId, a.selectedOption);
  }
  if (answers.size !== selected.length || selected.some((s) => !answers.has(s.questionId))) {
    throw badRequest('answers_mismatch', 'Answers must cover exactly the questions of this quiz');
  }

  // Server-side scoring from the bank's answer keys; the client never states correctness.
  const responses: PresentedResponse[] = selected.map((s) => {
    const q = ctx.catalog.questions.get(s.questionId)!;
    const choice = answers.get(s.questionId) ?? null;
    if (choice !== null && choice >= q.options.length) throw badRequest('invalid_option', `Question ${q.id} has no option ${choice}`);
    const correct = choice !== null && choice === q.answer;
    return {
      questionId: q.id,
      answered: choice !== null,
      correct,
      pointsEarned: correct ? q.points : 0,
      pointsPossible: q.points,
      level: q.level,
      source: q.source,
      examEquivalent: q.examEquivalent,
      difficulty: q.difficulty,
      luIds: q.luIds,
      topicIds: q.topicIds,
    };
  });

  const seq = await nextSeq(ctx);
  const outcome = applySubmission(ctx.state, ctx.catalog, {
    kind: quiz.kind,
    plannedOn: parseLocalDate(quiz.planned_on),
    issuedFor: quiz.issued_for as AttemptTarget | null,
    today: ctx.today,
    examAttemptOn: parseLocalDate(ctx.journey.attempt_on),
    responses,
  });
  faultAfterCore?.();

  const transitions = outcome.debt.transitions.map((t) => t.kind);
  // The same unit links that are stored with each response below (quiz_response.learning_unit_ids).
  const unitCounts = unitAnswerCounts(responses);
  const result: QuizResult = {
    quizId: quiz.id,
    kind: quiz.kind,
    submittedOn: ctx.today,
    score: outcome.score.score,
    pointsEarned: outcome.score.pointsEarned,
    pointsPossible: outcome.score.pointsPossible,
    qualifying: outcome.score.qualifying,
    cleared: transitions.includes('debt_item_cleared') ? 'debt_item' : transitions.includes('required_assessment_resolved') ? 'required_assessment' : null,
    debtNoEffect: outcome.debt.noEffect,
    lockReleased: transitions.includes('lock_released'),
    debtOutstanding: outcome.debt.state.items.length,
    locked: outcome.debt.state.locked,
    questions: selected.map((s) => {
      const q = ctx.catalog.questions.get(s.questionId)!;
      const r = responses.find((x) => x.questionId === s.questionId)!;
      return { questionId: q.id, answered: r.answered, correct: r.correct, correctOption: q.answer };
    }),
    units: outcome.units.map((u) => ({
      learningUnitId: u.luId,
      title: ctx.catalog.units.get(u.luId)?.title ?? u.luId,
      retentionBefore: u.before.retention.demonstratedRetention,
      retentionAfter: u.after.retention.demonstratedRetention,
      masteryBefore: u.before.mastery.level,
      masteryAfter: u.after.mastery.level,
      ...countsFor(unitCounts, u.luId),
      status: u.after.schedule.status,
      nextDueOn: u.after.schedule.nextDueOn,
      exited: u.exited,
      reasons: [...u.reasons],
    })),
    readiness:
      outcome.snapshot === null
        ? null
        : { overall: outcome.snapshot.overall, changedChapterIds: [...outcome.snapshot.touchedChapterIds], reasons: visibleReasonCodes(outcome.snapshot.reasons) }, // D-04 §9
  };

  await ctx.trx
    .insertInto('quiz_submission')
    .values({
      quiz_id: quiz.id,
      journey_id: ctx.journey.id,
      user_id: ctx.student.id,
      event_seq: seq,
      submitted_on: ctx.today,
      submitted_at: ctx.now,
      request_hash: hash,
      score: outcome.score.score,
      points_earned: outcome.score.pointsEarned,
      points_possible: outcome.score.pointsPossible,
      qualifying: outcome.score.qualifying,
      result: JSON.stringify(result),
    })
    .execute();
  for (const [i, r] of responses.entries()) {
    await ctx.trx
      .insertInto('quiz_response')
      .values({
        quiz_id: quiz.id,
        question_id: r.questionId,
        journey_id: ctx.journey.id,
        user_id: ctx.student.id,
        event_seq: seq,
        ord: i,
        selected_option: answers.get(r.questionId) ?? null,
        answered: r.answered,
        correct: r.correct,
        points_earned: r.pointsEarned,
        points_possible: r.pointsPossible,
        level: r.level,
        source: r.source,
        exam_equivalent: r.examEquivalent,
        difficulty: r.difficulty,
        learning_unit_ids: [...r.luIds],
        topic_ids: [...r.topicIds],
        first_time: outcome.firstTime[i] === true,
      })
      .execute();
  }
  await persistLus(ctx.trx, ctx.journey.id, ctx.state, outcome.units.map((u) => u.luId), seq, ctx.now);
  await persistDebt(ctx.trx, ctx.journey.id, ctx.state.debt, seq, ctx.now);
  if (outcome.snapshot !== null) await persistSnapshot(ctx.trx, ctx.journey.id, outcome.snapshot, seq);
  return result;
}

// ── Dashboard (DASH-01) ───────────────────────────────────────────────────────────────────────────

/** Shared by the dashboard and the progress page so both show identical readiness (RDY-03, Q-36, Q-46). Read-only. */
export async function readinessView(
  db: Kysely<Database> | Transaction<Database>,
  journeyId: string,
  catalog: Catalog,
  snapshot: JourneyState['snapshot'],
): Promise<ReadinessView> {
  if (snapshot === null || snapshot.overall === null) return { status: 'not_yet_assessed' };
  // Q-46: which topics the student has answered official PYQs / L3-L4 questions in, from the stored responses.
  const rows = await db
    .selectFrom('quiz_response')
    .select(['answered', 'source', 'level', 'topic_ids'])
    .where('journey_id', '=', journeyId)
    .where('answered', '=', true)
    .where((eb) => eb.or([eb('source', '=', 'official_pyq'), eb('level', '>=', 3)]))
    .execute();
  const answered = answeredTopics(rows.map((r) => ({ answered: r.answered, source: r.source, level: r.level, topicIds: r.topic_ids })));
  return {
    status: 'assessed',
    overall: snapshot.overall,
    chapters: snapshot.chapters.map((c) => ({
      chapterId: c.chapterId,
      title: catalog.chapters.find((x) => x.id === c.chapterId)?.title ?? c.chapterId,
      readiness: c.readiness,
      coverage: c.coverage,
      mainWeakness: c.mainWeaknessTopicId === null ? null : (catalog.topicTitles.get(c.mainWeaknessTopicId) ?? null),
      assessed: c.assessed,
      components: chapterComponentsView(c, answered), // RDY-03, Q-36, Q-46
    })),
    reasons: visibleReasonCodes(snapshot.reasons), // D-04 §9: internal codes never leave the server
  };
}

export async function dashboard(ctx: JourneyContext): Promise<Dashboard> {
  const { state, today } = ctx;
  const required = state.ledger.get(today)?.required ?? null;
  const resolved = state.debt.requiredResolvedOn === today;
  const primarySubmitted = await primarySubmittedForToday(ctx);
  const items = state.debt.items;
  const units = [...state.lus.entries()]
    .map(([id, s]) => ({
      learningUnitId: id,
      title: ctx.catalog.units.get(id)?.title ?? id,
      status: s.schedule.status,
      cycle: s.schedule.cycle,
      anchorOn: s.schedule.anchorOn,
      nextDueOn: s.schedule.nextDueOn,
      masteryLevel: s.mastery.level,
      demonstratedRetention: s.retention.demonstratedRetention,
    }))
    .sort((a, b) => (a.nextDueOn ?? '9999').localeCompare(b.nextDueOn ?? '9999') || a.learningUnitId.localeCompare(b.learningUnitId));
  // Q-51: units carried forward after today's review is resolved make tomorrow the next review.
  const { nextReviewOn, carriedForward } = reviewOutlook(
    units.filter((u) => u.status === 'active').map((u) => u.nextDueOn).filter((d): d is LocalDate => d !== null),
    today,
    required !== null && resolved,
  );

  const nextAction: NextAction = deriveNextAction({
    requiredToday: required === null ? 'none' : resolved ? 'resolved' : 'open',
    primarySubmitted,
    debtOutstanding: items.length,
    locked: state.debt.locked,
    hasUnits: units.length > 0,
    nextReviewOn,
    carriedForward,
    lockThreshold: PARAMS.debt.lockThreshold,
  });

  return {
    today,
    journey: toJourneySummary(ctx.journey),
    nextAction,
    requiredToday: required === null ? null : { dueLearningUnitIds: [...required], resolved, primarySubmitted },
    debt: { outstanding: items.length, locked: state.debt.locked, items: items.map((i) => ({ requiredOn: i.requiredOn, dueCount: i.dueLuIds.length })) },
    readiness: await readinessView(ctx.trx, ctx.journey.id, ctx.catalog, ctx.state.snapshot),
    units,
    nextReviewOn,
  };
}
