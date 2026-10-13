/**
 * Data integrity on real PostgreSQL: server-side isolation between students, duplicate and concurrent requests,
 * all-or-nothing submission processing, append-only facts, and reference-data ingestion rules.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizView } from '@mars/contracts';
import { ingestFixture, ReferenceDataError, validateFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, createTestDatabase, type TestApp } from './support/harness.ts';
import { answersFor, buildQuiz, dashboard, enrol, FIXTURE, journeyIdOf, logBody, logUnits, middayOf, setup, submit } from './support/workflow.ts';

const HASH = 'lu.alg.hashing';
const DP = 'lu.alg.dynamic-programming';

describe('isolation between students (D-18 server-side authorization)', () => {
  let t: TestApp;
  let alice: string;
  let bob: string;
  let aliceQuiz: QuizView;

  before(async () => {
    t = await setup();
    alice = await enrol(t, 'alice');
    assert.equal((await logUnits(t, alice, [HASH])).status, 200);
    t.clock.set(middayOf(1));
    aliceQuiz = (await buildQuiz(t, alice, 'primary')).body;
    bob = await enrol(t, 'bob');
  });
  after(async () => t.close());

  it("another student's quiz is not found: read, submit and result (404)", async () => {
    assert.equal((await call(t.app, 'GET', `/api/journey/quizzes/${aliceQuiz.quizId}`, bob)).status, 404);
    assert.equal((await submit(t, bob, aliceQuiz, 'correct')).status, 404);
    assert.equal((await call(t.app, 'GET', `/api/journey/quizzes/${aliceQuiz.quizId}/result`, bob)).status, 404);
    const own = await call(t.app, 'GET', `/api/journey/quizzes/${aliceQuiz.quizId}`, alice);
    assert.equal(own.status, 200);
  });

  it("each dashboard shows only that student's units", async () => {
    assert.deepEqual((await dashboard(t, bob)).units, []);
    assert.deepEqual((await dashboard(t, alice)).units.map((u: { learningUnitId: string }) => u.learningUnitId), [HASH]);
  });

  it('unregistered and unauthenticated callers are refused', async () => {
    const stranger = await t.token('dev|stranger');
    assert.equal((await call(t.app, 'GET', '/api/journey/dashboard', stranger)).status, 403);
    assert.equal((await call(t.app, 'GET', '/api/journey/dashboard', null)).status, 401);
    const noJourney = await t.token('dev|carol');
    await call(t.app, 'POST', '/api/me', noJourney, { timezone: 'Asia/Kolkata' });
    const r = await call(t.app, 'GET', '/api/journey/dashboard', noJourney);
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'no_active_journey');
  });
});

describe('duplicate and concurrent requests (D-09 §3.2, §3.4)', () => {
  let t: TestApp;
  let token: string;

  before(async () => {
    t = await setup();
    token = await enrol(t, 'dina');
  });
  after(async () => t.close());

  it('the same learning log sent five times at once is recorded once', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => logUnits(t, token, [HASH, DP], 'same-key-0001')));
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.body)));
    assert.equal(new Set(results.map((r) => r.body.sessionId)).size, 1);
    const rows = await t.database.handle.db.selectFrom('learning_session').select('id').execute();
    assert.equal(rows.length, 1);
    const reused = await call(t.app, 'POST', '/api/journey/learning-sessions', token, { ...logBody([HASH]), source: 'Video' }, { 'idempotency-key': 'same-key-0001' });
    assert.equal(reused.status, 409);
  });

  it('a missing Idempotency-Key is refused', async () => {
    const r = await call(t.app, 'POST', '/api/journey/learning-sessions', token, logBody([HASH]));
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'idempotency_key_required');
  });

  it('different logs sent concurrently get distinct, consecutive event numbers', async () => {
    const results = await Promise.all([logUnits(t, token, [HASH]), logUnits(t, token, [DP]), logUnits(t, token, [HASH, DP])]);
    assert.ok(results.every((r) => r.status === 200));
    const seqs = (await t.database.handle.db.selectFrom('learning_session').select('event_seq').orderBy('event_seq').execute()).map((r) => r.event_seq);
    assert.deepEqual(seqs, [1, 2, 3, 4]);
  });

  it('five concurrent identical submissions apply once and all return the same result', async () => {
    t.clock.set(middayOf(1));
    const quiz: QuizView = (await buildQuiz(t, token, 'primary')).body;
    const body = answersFor(quiz, 'correct');
    const results = await Promise.all(Array.from({ length: 5 }, () => call(t.app, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, token, body)));
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
    for (const r of results) assert.deepEqual(r.body, results[0]!.body);
    const db = t.database.handle.db;
    assert.equal((await db.selectFrom('quiz_submission').select('quiz_id').execute()).length, 1);
    assert.equal((await db.selectFrom('readiness_snapshot').select('event_seq').execute()).length, 1);
    const report = await verifyJourney(db, await journeyIdOf(t, token));
    assert.deepEqual(report.mismatches, []);
  });
});

describe('all-or-nothing submission processing (D-09 §3.2)', () => {
  it('a failure after the core ran leaves no trace, and the same submission then succeeds', async () => {
    const database = await createTestDatabase();
    await ingestFixture(database.handle.db, FIXTURE);
    let fail = true;
    const t = await setup({
      database,
      deps: {
        faultInjection: {
          afterCoreBeforeCommit: () => {
            if (fail) throw new Error('injected failure after evidence processing');
          },
        },
      },
    });
    try {
      const token = await enrol(t, 'eli');
      await logUnits(t, token, [HASH]);
      t.clock.set(middayOf(1));
      const quiz: QuizView = (await buildQuiz(t, token, 'primary')).body;
      const db = database.handle.db;
      const before = { lu: await db.selectFrom('lu_state').selectAll().execute(), debt: await db.selectFrom('debt_state').selectAll().execute() };

      const failed = await submit(t, token, quiz, 'correct');
      assert.equal(failed.status, 500);
      assert.equal(failed.body.error, 'internal_error');
      assert.equal('stack' in failed.body, false, 'no internals leak to the client');
      assert.equal((await db.selectFrom('quiz_submission').select('quiz_id').execute()).length, 0);
      assert.equal((await db.selectFrom('quiz_response').select('quiz_id').execute()).length, 0);
      assert.equal((await db.selectFrom('readiness_snapshot').select('event_seq').execute()).length, 0);
      assert.deepEqual(await db.selectFrom('lu_state').selectAll().execute(), before.lu, 'LU state untouched');
      assert.deepEqual(await db.selectFrom('debt_state').selectAll().execute(), before.debt, 'debt untouched');

      fail = false;
      const retried = await submit(t, token, quiz, 'correct');
      assert.equal(retried.status, 200);
      assert.equal(retried.body.cleared, 'required_assessment');
      assert.deepEqual((await verifyJourney(db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
      await database.drop();
    }
  });
});

describe('append-only facts (A-08)', () => {
  it('submitted facts and snapshots cannot be updated or deleted; a ledger day closes only once', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'fay');
      await logUnits(t, token, [HASH]);
      t.clock.set(middayOf(1));
      const quiz: QuizView = (await buildQuiz(t, token, 'primary')).body;
      assert.equal((await submit(t, token, quiz, 'wrong')).status, 200);
      const db = t.database.handle.db;
      await assert.rejects(db.updateTable('quiz_submission').set({ score: 1, qualifying: true }).execute(), /append-only/);
      await assert.rejects(db.updateTable('quiz_response').set({ correct: true }).execute(), /append-only/);
      await assert.rejects(db.deleteFrom('learning_session').execute(), /append-only/);
      await assert.rejects(db.deleteFrom('readiness_snapshot').execute(), /append-only/);
      await assert.rejects(db.updateTable('day_ledger').set({ closed_at: new Date() }).where('closed_at', 'is not', null).execute(), /closed once/);
    } finally {
      await t.close();
    }
  });
});

describe('reference data ingestion (D-09 §3.1, QS-02/03/05)', () => {
  it('loads once, is idempotent, and refuses changed content under the same version', async () => {
    const database = await createTestDatabase();
    try {
      assert.equal(await ingestFixture(database.handle.db, FIXTURE), 'loaded');
      assert.equal(await ingestFixture(database.handle.db, FIXTURE), 'unchanged');
      const changed = { ...FIXTURE, questions: FIXTURE.questions.map((q, i) => (i === 0 ? { ...q, answer: 0 } : q)) };
      await assert.rejects(ingestFixture(database.handle.db, changed), ReferenceDataError);
      const count = await database.handle.db.selectFrom('question').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
      assert.equal(Number(count.n), FIXTURE.questions.length);
    } finally {
      await database.drop();
    }
  });

  it('rejects PYQ labels without an official source, AI-generated questions, and broken references', () => {
    const q0 = FIXTURE.questions[0]!;
    const variant = (patch: Partial<ReferenceFixture>): ReferenceFixture => ({ ...FIXTURE, ...patch });
    assert.throws(() => validateFixture(variant({ questions: [{ ...q0, officialPyq: true, level: 3 }] })), /PYQ/);
    assert.throws(() => validateFixture(variant({ questionSources: FIXTURE.questionSources.map((s) => ({ ...s, aiGenerated: true })) })), /QS-05/);
    assert.throws(() => validateFixture(variant({ questions: [{ ...q0, learningUnitIds: ['lu.missing'] }] })), /unknown unit/);
    assert.throws(() => validateFixture(variant({ questions: [{ ...q0, answer: 9 }] })), /answer index/);
    assert.throws(() => validateFixture(variant({ chapters: [{ ...FIXTURE.chapters[0]!, topics: [] }] })), /no topics/);
  });

  it('the database itself refuses a PYQ label on a non-PYQ source (defence in depth)', async () => {
    const database = await createTestDatabase();
    try {
      await ingestFixture(database.handle.db, FIXTURE);
      await assert.rejects(database.handle.db.updateTable('question').set({ is_official_pyq: true }).where('id', '=', FIXTURE.questions[0]!.id).execute(), /official PYQ/);
    } finally {
      await database.drop();
    }
  });
});
