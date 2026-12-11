/**
 * The vertical student workflow on real PostgreSQL: register → start a GATE CSE journey → log learning (Day 0)
 * → required quiz on Day 1 → server-scored submission → core state, debt, readiness → dashboard next action.
 * Stored state is checked against direct @mars/core calls and against replay from facts.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  addDays,
  applyLuEvidence,
  createMasteryState,
  createRetentionState,
  createRevisionSchedule,
  ENGINE_VERSION,
  parseLocalDate,
  PARAMETER_SET_V2 as P,
} from '@mars/core';
import type { QuizResult, QuizView, SyllabusView } from '@mars/contracts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, type TestApp } from './support/harness.ts';
import { buildQuiz, dashboard, DAY0, enrol, EXAM_ON, FIXTURE, journeyIdOf, logBody, logUnits, middayOf, QUESTION_UNITS, setup, submit } from './support/workflow.ts';

const SEARCH = 'lu.alg.binary-search-sorting';
const TCP = 'lu.cn.tcp';

describe('student workflow (end to end)', () => {
  let t: TestApp;
  let token: string;
  let quiz: QuizView;
  let result: QuizResult;

  before(async () => {
    t = await setup();
    token = await enrol(t, 'asha');
  });
  after(async () => t.close());

  it('lists GATE CSE and allows one active journey only (MODE-02)', async () => {
    const exams = await call(t.app, 'GET', '/api/exams', token);
    assert.deepEqual(exams.body.exams.map((e: { id: string }) => e.id), ['gate-cse']);
    const again = await call(t.app, 'POST', '/api/journeys', token, { examId: 'gate-cse', attemptOn: EXAM_ON });
    assert.equal(again.status, 409);
    assert.equal(again.body.error, 'journey_exists');
  });

  it('serves the syllabus with curated learning units and the development-content note (D-25, D-27)', async () => {
    const s = await call(t.app, 'GET', '/api/journey/syllabus', token);
    assert.equal(s.status, 200);
    assert.deepEqual(s.body.chapters.map((c: { title: string }) => c.title), ['Algorithms', 'Computer Networks']);
    assert.match(s.body.sourceNote, /Development fixture/);
  });

  it('Q-39: every learning unit in the development fixture stays loggable (D-25 §2)', async () => {
    const s = await call(t.app, 'GET', '/api/journey/syllabus', token);
    const units = (s.body.chapters as SyllabusView['chapters']).flatMap((c) => c.topics.flatMap((tp) => tp.learningUnits));
    assert.deepEqual([...new Set(units.map((u) => u.id))].sort(), FIXTURE.learningUnits.map((u) => u.id).sort(), 'every fixture unit is offered');
    assert.deepEqual(units.filter((u) => !u.loggable).map((u) => u.id), []);
  });

  it('Day 0: logging starts cycles, changes no readiness, and requires nothing today (LOG-04, Q-33)', async () => {
    const logged = await logUnits(t, token, [SEARCH, TCP]);
    assert.equal(logged.status, 200, JSON.stringify(logged.body));
    assert.deepEqual(
      logged.body.units.map((u: { outcome: string; nextDueOn: string }) => [u.outcome, u.nextDueOn]),
      [
        ['cycle_started', '2026-10-02'],
        ['cycle_started', '2026-10-02'],
      ],
    );
    const d = await dashboard(t, token);
    assert.equal(d.today, DAY0);
    assert.equal(d.requiredToday, null, 'new learning does not make Day 0 required');
    assert.deepEqual(d.readiness, { status: 'not_yet_assessed' });
    assert.equal(d.nextAction.kind, 'log_learning');
    assert.equal(d.nextReviewOn, '2026-10-02');
    const noQuiz = await buildQuiz(t, token, 'primary');
    assert.equal(noQuiz.status, 409);
    assert.equal(noQuiz.body.error, 'nothing_due');
  });

  it('rejects a log that names a unit outside the selected topics (LOG-03 bounded choice)', async () => {
    const r = await call(t.app, 'POST', '/api/journey/learning-sessions', token, { ...{ topicIds: ['gate-cse.cn.transport'], learningUnitIds: [SEARCH] }, whatLearned: 'x', source: 'y', perceivedDifficulty: 'easy', depth: 'overview' }, { 'idempotency-key': 'key-outside-topics' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'unit_not_in_topics');
  });

  it('Day 1: closing Day 0 creates no debt; the required quiz covers the due units at L1 (DEBT-01, D-26)', async () => {
    t.clock.set(middayOf(1));
    const d = await dashboard(t, token);
    assert.equal(d.today, '2026-10-02');
    assert.equal(d.debt.outstanding, 0);
    assert.deepEqual(d.requiredToday, { dueLearningUnitIds: [SEARCH, TCP], resolved: false, primarySubmitted: false });
    assert.equal(d.nextAction.kind, 'take_primary_quiz');

    const built = await buildQuiz(t, token, 'primary');
    assert.equal(built.status, 200);
    quiz = built.body;
    assert.ok(quiz.estimatedSeconds <= 15 * 60);
    assert.ok(quiz.questions.length > 0);
    for (const q of quiz.questions) {
      assert.equal(q.level, 1, 'mastery L0 targets L1');
      assert.ok(QUESTION_UNITS.get(q.questionId)!.some((u) => u === SEARCH || u === TCP));
      assert.equal(q.sourceLabel, 'Practice question (not a PYQ)', 'QS-02: never presented as a PYQ');
      assert.equal('answer' in q, false, 'the answer key never reaches the client');
    }
    const again = await buildQuiz(t, token, 'primary');
    assert.equal(again.body.quizId, quiz.quizId, 'one open quiz per kind per day');
  });

  it('submits; the server scores it, resolves the required assessment and updates readiness', async () => {
    const r = await submit(t, token, quiz, 'correct');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    result = r.body;
    assert.equal(result.score, 1);
    assert.equal(result.qualifying, true);
    assert.equal(result.cleared, 'required_assessment');
    assert.equal(result.debtOutstanding, 0);
    assert.ok(result.questions.every((q) => q.correct && q.answered));
    assert.deepEqual(result.units.map((u) => u.learningUnitId), [SEARCH, TCP]);
    for (const u of result.units) {
      assert.equal(u.retentionBefore, null);
      assert.ok(u.retentionAfter !== null && u.retentionAfter > 0);
      assert.equal(u.status, 'active');
      assert.ok(u.nextDueOn !== null && u.nextDueOn > '2026-10-02');
    }
    assert.ok(result.readiness !== null && result.readiness.overall !== null && result.readiness.overall > 0);
    assert.deepEqual([...result.readiness!.changedChapterIds].sort(), ['gate-cse.alg', 'gate-cse.cn']);

    const d = await dashboard(t, token);
    assert.equal(d.readiness.status, 'assessed');
    assert.equal(d.requiredToday.resolved, true);
    assert.equal(d.nextAction.kind, 'log_learning');
    // DASH-01: no date in the message; the next review is strictly after today.
    assert.doesNotMatch(d.nextAction.message, /\d{4}-\d{2}-\d{2}/);
    assert.ok(d.nextReviewOn !== null && d.nextReviewOn > d.today);
  });

  it('stored LU state equals a direct @mars/core computation, with both versions recorded', async () => {
    const journeyId = await journeyIdOf(t, token);
    const rows = await t.database.handle.db.selectFrom('lu_state').selectAll().where('journey_id', '=', journeyId).orderBy('learning_unit_id').execute();
    const day0 = parseLocalDate(DAY0);
    for (const row of rows) {
      const responses = quiz.questions
        .filter((q) => QUESTION_UNITS.get(q.questionId)!.includes(row.learning_unit_id))
        .map((q) => {
          const f = FIXTURE.questions.find((x) => x.id === q.questionId)!;
          return { correct: true, difficulty: null, mappedLuCount: f.learningUnitIds.length, level: f.level, source: 'practice' as const, examEquivalent: false, firstTime: true };
        });
      const expected = applyLuEvidence(
        {
          state: { retention: createRetentionState(day0, P), mastery: createMasteryState(), schedule: createRevisionSchedule(day0, P).schedule },
          attemptKind: 'primary_recommended',
          responses,
          assessedOn: addDays(day0, 1),
          confidence: null,
          examAttemptOn: parseLocalDate(EXAM_ON),
        },
        P,
      ).state;
      assert.deepEqual(row.state, JSON.parse(JSON.stringify(expected)), row.learning_unit_id);
      assert.equal(row.parameter_set_version, P.version);
      assert.equal(row.engine_version, ENGINE_VERSION);
    }
  });

  it('duplicate submission returns the stored result; a different one is refused (D-09 §3.4)', async () => {
    const same = await submit(t, token, quiz, 'correct');
    assert.equal(same.status, 200);
    assert.deepEqual(same.body, result);
    const different = await submit(t, token, quiz, 'wrong');
    assert.equal(different.status, 409);
    assert.equal(different.body.error, 'already_submitted');
    const stored = await call(t.app, 'GET', `/api/journey/quizzes/${quiz.quizId}/result`, token);
    assert.deepEqual(stored.body, result);
    const submissions = await t.database.handle.db.selectFrom('quiz_submission').select('quiz_id').execute();
    assert.equal(submissions.length, 1);
  });

  it('no second primary quiz once today is resolved (CAD-01, no retries D-27)', async () => {
    const r = await buildQuiz(t, token, 'primary');
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'already_resolved');
  });

  it('rejects answers that do not match the quiz, and client-claimed correctness', async () => {
    t.clock.set(middayOf(5));
    await dashboard(t, token);
    const built = await buildQuiz(t, token, 'primary');
    assert.equal(built.status, 200, 'both units are due again by Day 5');
    const q = built.body as QuizView;
    const missing = await call(t.app, 'POST', `/api/journey/quizzes/${q.quizId}/submission`, token, { answers: [{ questionId: 'q.not-in-quiz', selectedOption: 0 }] });
    assert.equal(missing.status, 400);
    const claimed = await call(t.app, 'POST', `/api/journey/quizzes/${q.quizId}/submission`, token, { answers: q.questions.map((x) => ({ questionId: x.questionId, selectedOption: 0, correct: true })) });
    assert.equal(claimed.status, 400, 'unknown fields such as `correct` are rejected');
  });

  it('replaying the facts reproduces every stored derived value (TECHNICAL_ARCHITECTURE §3.5)', async () => {
    const report = await verifyJourney(t.database.handle.db, await journeyIdOf(t, token));
    assert.deepEqual(report.mismatches, []);
    assert.ok(report.events >= 2);
  });

  it('replay detects tampered derived state (non-vacuity)', async () => {
    const db = t.database.handle.db;
    const journeyId = await journeyIdOf(t, token);
    const row = await db.selectFrom('lu_state').selectAll().where('journey_id', '=', journeyId).where('learning_unit_id', '=', SEARCH).executeTakeFirstOrThrow();
    const tampered = row.state as { retention: { halfLifeDays: number } };
    tampered.retention.halfLifeDays += 1;
    await db.updateTable('lu_state').set({ state: JSON.stringify(tampered) }).where('journey_id', '=', journeyId).where('learning_unit_id', '=', SEARCH).execute();
    const report = await verifyJourney(db, journeyId);
    assert.deepEqual(report.mismatches, [`LU state ${SEARCH}`]);
  });
});

describe('Q-48: a log needs only topics, units, perceived difficulty and depth (LOG-01)', () => {
  let t: TestApp;
  let token: string;

  before(async () => {
    t = await setup();
    token = await enrol(t, 'q48');
  });
  after(async () => t.close());

  it('Q-48: logs without description or source and stores both as null', async () => {
    const { whatLearned: _w, source: _s, ...minimal } = logBody([SEARCH]);
    assert.deepEqual(Object.keys(minimal).sort(), ['depth', 'learningUnitIds', 'perceivedDifficulty', 'topicIds']);
    const logged = await call(t.app, 'POST', '/api/journey/learning-sessions', token, minimal, { 'idempotency-key': randomUUID() });
    assert.equal(logged.status, 200, JSON.stringify(logged.body));
    assert.equal(logged.body.units[0].outcome, 'cycle_started');
    const row = await t.database.handle.db.selectFrom('learning_session').select(['what_learned', 'source']).where('id', '=', logged.body.sessionId).executeTakeFirstOrThrow();
    assert.deepEqual(row, { what_learned: null, source: null });
    assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, [], 'replay is unaffected');
  });

  it('Q-48: an empty description or source is refused, not stored as empty', async () => {
    for (const field of ['whatLearned', 'source'] as const) {
      const r = await call(t.app, 'POST', '/api/journey/learning-sessions', token, { ...logBody([TCP]), [field]: '' }, { 'idempotency-key': randomUUID() });
      assert.equal(r.status, 400, field);
    }
  });
});
