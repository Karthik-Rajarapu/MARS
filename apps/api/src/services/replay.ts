/**
 * Replay verification (TECHNICAL_ARCHITECTURE §3.5, §4.5; D-09 §3.5). Rebuilds a journey's derived state from its
 * facts (learning sessions, quiz plans, submissions with their stored responses) and the immutable reference data,
 * through the same engine the live path uses, and compares it with what is stored.
 */
import { isDeepStrictEqual } from 'node:util';
import { createDebtState, parseLocalDate, type AttemptTarget, type LocalDate } from '@mars/core';
import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.ts';
import { loadCatalog } from './catalog.ts';
import { applyLog, applySubmission, catchUp, type JourneyState, type QuizKindName } from './engine.ts';

export interface ReplayReport {
  readonly journeyId: string;
  readonly events: number;
  readonly mismatches: string[];
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

export async function verifyJourney(db: Kysely<Database>, journeyId: string): Promise<ReplayReport> {
  const journey = await db.selectFrom('journey').selectAll().where('id', '=', journeyId).executeTakeFirstOrThrow();
  const catalog = await loadCatalog(db, journey.syllabus_version_id);
  const sessions = await db.selectFrom('learning_session').select(['event_seq', 'logged_on', 'learning_unit_ids']).where('journey_id', '=', journeyId).execute();
  const submissions = await db
    .selectFrom('quiz_submission')
    .innerJoin('quiz', 'quiz.id', 'quiz_submission.quiz_id')
    .select(['quiz_submission.event_seq', 'quiz_submission.submitted_on', 'quiz_submission.quiz_id', 'quiz_submission.score', 'quiz.kind', 'quiz.planned_on', 'quiz.issued_for'])
    .where('quiz_submission.journey_id', '=', journeyId)
    .execute();
  const responses = await db.selectFrom('quiz_response').selectAll().where('journey_id', '=', journeyId).orderBy('event_seq').orderBy('ord').execute();
  const snapshots = await db.selectFrom('readiness_snapshot').select(['event_seq', 'snapshot']).where('journey_id', '=', journeyId).execute();
  const storedSnapshots = new Map(snapshots.map((s) => [s.event_seq, s.snapshot]));

  const events = [
    ...sessions.map((s) => ({ seq: s.event_seq, day: s.logged_on, session: s, submission: null })),
    ...submissions.map((s) => ({ seq: s.event_seq, day: s.submitted_on, session: null, submission: s })),
  ].sort((a, b) => a.seq - b.seq);

  const mismatches: string[] = [];
  const state: JourneyState = {
    startedOn: parseLocalDate(journey.started_on),
    lus: new Map(),
    debt: createDebtState(),
    ledger: new Map(),
    history: [],
    answered: new Set(),
    snapshot: null,
  };
  let rebuiltSnapshots = 0;
  for (const event of events) {
    const day = parseLocalDate(event.day);
    catchUp(state, day);
    if (event.session !== null) {
      applyLog(state, event.session.learning_unit_ids, day);
      continue;
    }
    const s = event.submission!;
    const rows = responses.filter((r) => r.quiz_id === s.quiz_id);
    const outcome = applySubmission(state, catalog, {
      kind: s.kind as QuizKindName,
      plannedOn: parseLocalDate(s.planned_on),
      issuedFor: s.issued_for as AttemptTarget | null,
      today: day,
      examAttemptOn: parseLocalDate(journey.attempt_on),
      responses: rows.map((r) => ({
        questionId: r.question_id,
        answered: r.answered,
        correct: r.correct,
        pointsEarned: r.points_earned,
        pointsPossible: r.points_possible,
        level: r.level as 1 | 2 | 3 | 4,
        source: r.source,
        examEquivalent: r.exam_equivalent,
        difficulty: r.difficulty,
        luIds: r.learning_unit_ids,
        topicIds: r.topic_ids,
      })),
    });
    rows.forEach((r, i) => {
      if (r.first_time !== outcome.firstTime[i]) mismatches.push(`event ${s.event_seq}: first-time flag of ${r.question_id}`);
    });
    if (outcome.score.score !== s.score) mismatches.push(`event ${s.event_seq}: score ${outcome.score.score} ≠ stored ${s.score}`);
    if (outcome.snapshot !== null) {
      rebuiltSnapshots += 1;
      if (!isDeepStrictEqual(plain(outcome.snapshot), storedSnapshots.get(s.event_seq))) mismatches.push(`event ${s.event_seq}: readiness snapshot`);
    }
  }
  if (rebuiltSnapshots !== snapshots.length) mismatches.push(`readiness snapshots: rebuilt ${rebuiltSnapshots}, stored ${snapshots.length}`);

  // Bring the ledger to the last day the live system opened.
  const ledgerRows = await db.selectFrom('day_ledger').select(['local_date', 'required_lu_ids', 'closed_at']).where('journey_id', '=', journeyId).orderBy('local_date').execute();
  const lastDay = ledgerRows.at(-1)?.local_date;
  if (lastDay !== undefined) catchUp(state, parseLocalDate(lastDay));

  const storedLus = await db.selectFrom('lu_state').select(['learning_unit_id', 'state']).where('journey_id', '=', journeyId).execute();
  if (storedLus.length !== state.lus.size) mismatches.push(`LU count: rebuilt ${state.lus.size}, stored ${storedLus.length}`);
  for (const row of storedLus) {
    if (!isDeepStrictEqual(plain(state.lus.get(row.learning_unit_id)), row.state)) mismatches.push(`LU state ${row.learning_unit_id}`);
  }
  const storedDebt = await db.selectFrom('debt_state').select('state').where('journey_id', '=', journeyId).executeTakeFirst();
  if (storedDebt !== undefined ? !isDeepStrictEqual(plain(state.debt), storedDebt.state) : state.debt.lastClosedOn !== null) mismatches.push('debt state');
  if (ledgerRows.length !== state.ledger.size) mismatches.push(`ledger days: rebuilt ${state.ledger.size}, stored ${ledgerRows.length}`);
  for (const row of ledgerRows) {
    const rebuilt = state.ledger.get(row.local_date as LocalDate);
    if (rebuilt === undefined || !isDeepStrictEqual(rebuilt.required === null ? null : [...rebuilt.required], row.required_lu_ids) || rebuilt.closed !== (row.closed_at !== null)) {
      mismatches.push(`ledger day ${row.local_date}`);
    }
  }
  return { journeyId, events: events.length, mismatches };
}
