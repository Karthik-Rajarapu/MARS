/**
 * RDY-03, DASH-01 on real PostgreSQL: GET /api/journey/progress is read-only, lists every chapter in syllabus order
 * with unit statuses from stored state (Q-39, EXIT-01), and shows the dashboard's own readiness (Q-36, Q-46).
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Dashboard, JourneyProgress, ProgressUnit } from '@mars/contracts';
import { ingestFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { call, createTestApp, TestClock, type TestApp } from './support/harness.ts';
import { enrol, FIXTURE, journeyIdOf, logUnits, middayOf, takeQuiz } from './support/workflow.ts';

const HASH = 'lu.alg.hashing'; // in review
const DP = 'lu.alg.dynamic-programming'; // exited
const SOON = 'lu.alg.coming-soon'; // not loggable (Q-39)
const VERSION = 'gate-cse-dev-2026.1-progress-test';
const URL_ = '/api/journey/progress';
const TOPIC = FIXTURE.learningUnits.find((u) => u.id === HASH)!.topicIds[0]!;
const UNTOUCHED = FIXTURE.learningUnits.find((u) => ![HASH, DP].includes(u.id))!; // loggable, never logged

function fixtureWithComingSoonUnit(): ReferenceFixture {
  const practice = FIXTURE.questionSources.find((s) => s.type === 'practice_material' && !s.aiGenerated)!;
  return {
    ...FIXTURE,
    syllabusVersion: { ...FIXTURE.syllabusVersion, id: VERSION, label: `${FIXTURE.syllabusVersion.label} (progress test)` },
    learningUnits: [...FIXTURE.learningUnits, { id: SOON, title: 'Amortised analysis', description: 'Aggregate analysis.', topicIds: [TOPIC] }],
    questions: [
      ...FIXTURE.questions,
      { id: 'progress.soon.l2', sourceId: practice.id, learningUnitIds: [SOON], level: 2, durationSeconds: 90, points: 1, stem: 'Amortised cost of append?', options: ['O(1)', 'O(n)', 'O(log n)', 'O(n log n)'], answer: 0 },
    ],
  };
}

describe('RDY-03, DASH-01 GET /api/journey/progress', () => {
  let t: TestApp;
  let token: string;
  let fresh: string;

  before(async () => {
    t = await createTestApp({ clock: new TestClock(middayOf(0)) });
    assert.equal(await ingestFixture(t.database.handle.db, fixtureWithComingSoonUnit()), 'loaded');
    fresh = await enrol(t, 'progress-fresh');
    token = await enrol(t, 'progress-student');
    assert.equal((await logUnits(t, token, [HASH, DP])).status, 200);
    const db = t.database.handle.db;
    const journeyId = await journeyIdOf(t, token);
    // EXIT-01 cannot be reached on the development content; store the state the core produces on exit.
    const row = await db.selectFrom('lu_state').selectAll().where('journey_id', '=', journeyId).where('learning_unit_id', '=', DP).executeTakeFirstOrThrow();
    const state = row.state as { schedule: Record<string, unknown> };
    const exited = { ...state, schedule: { ...state.schedule, status: 'exited', nextDueOn: null, scheduledIntervalDays: null, exitedOn: '2026-10-01' } };
    await db.updateTable('lu_state').set({ state: JSON.stringify(exited) }).where('journey_id', '=', journeyId).where('learning_unit_id', '=', DP).execute();
  });
  after(async () => t.close());

  const get = async (tok: string) => {
    const r = await call(t.app, 'GET', URL_, tok);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body as JourneyProgress;
  };
  const unitsOf = (p: JourneyProgress): Map<string, ProgressUnit> =>
    new Map(p.chapters.flatMap((c) => c.topics.flatMap((tp) => tp.units)).map((u) => [u.learningUnitId, u]));

  it('gives the exam, attempt date and days until the attempt', async () => {
    const p = await get(token);
    assert.equal(p.examName.length > 0, true);
    assert.equal(p.attemptOn, '2027-02-07');
    assert.equal(p.today, '2026-10-01');
    assert.equal(p.daysUntilAttempt, 129);
  });

  it('lists every syllabus chapter in syllabus order', async () => {
    const p = await get(token);
    const syllabus = (await call(t.app, 'GET', '/api/journey/syllabus', token)).body as { chapters: Array<{ id: string; topics: Array<{ id: string }> }> };
    assert.deepEqual(p.chapters.map((c) => c.chapterId), syllabus.chapters.map((c) => c.id));
    assert.deepEqual(p.chapters.map((c) => c.topics.map((x) => x.topicId)), syllabus.chapters.map((c) => c.topics.map((x) => x.id)));
  });

  it('shows one unit in each status, from stored state (Q-39, EXIT-01)', async () => {
    const units = unitsOf(await get(token));
    const hash = units.get(HASH)!;
    assert.equal(hash.status, 'in_review');
    assert.equal(hash.masteryLevel, 0);
    assert.match(hash.nextDueOn!, /^\d{4}-\d{2}-\d{2}$/);
    const dp = units.get(DP)!;
    assert.deepEqual([dp.status, dp.masteryLevel, dp.nextDueOn], ['locked_in', null, null]);
    const soon = units.get(SOON)!;
    assert.deepEqual([soon.status, soon.masteryLevel, soon.nextDueOn], ['coming_soon', null, null]);
    const untouched = units.get(UNTOUCHED.id)!;
    assert.deepEqual([untouched.status, untouched.masteryLevel, untouched.nextDueOn], ['not_started', null, null]);
  });

  it('marks chapters started only when one of their units has been logged', async () => {
    const p = await get(token);
    const hashChapter = p.chapters.find((c) => c.topics.some((tp) => tp.units.some((u) => u.learningUnitId === HASH)))!;
    assert.equal(hashChapter.started, true);
    assert.ok(p.chapters.some((c) => !c.started));
    assert.ok((await get(fresh)).chapters.every((c) => !c.started));
  });

  it('shows readiness exactly as the dashboard does, before and after assessment evidence (Q-36, Q-46)', async () => {
    const dash = async (tok: string) => (await call(t.app, 'GET', '/api/journey/dashboard', tok)).body as Dashboard;
    const same = async (tok: string) => {
      const p = await get(tok);
      const d = await dash(tok);
      if (d.readiness.status === 'not_yet_assessed') {
        assert.deepEqual(p.readiness, { status: 'not_yet_assessed' });
        assert.ok(p.chapters.every((c) => c.readiness === null));
      } else {
        assert.deepEqual(p.readiness, { status: 'assessed', overall: d.readiness.overall });
        for (const c of d.readiness.chapters) assert.deepEqual(p.chapters.find((x) => x.chapterId === c.chapterId)!.readiness, c);
      }
      return d.readiness.status;
    };
    assert.equal(await same(fresh), 'not_yet_assessed');
    assert.equal(await same(token), 'not_yet_assessed');
    t.clock.set(middayOf(1));
    await takeQuiz(t, token, 'primary', 'correct');
    assert.equal(await same(token), 'assessed');
  });

  it('writes nothing', async () => {
    const db = t.database.handle.db;
    const count = async () => {
      const n = async (table: 'learning_session' | 'lu_state' | 'journey' | 'day_ledger' | 'readiness_snapshot' | 'quiz' | 'quiz_response') =>
        Number((await db.selectFrom(table).select((eb) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);
      const seq = (await db.selectFrom('journey').select('next_event_seq').execute()).map((r) => r.next_event_seq);
      return [await n('learning_session'), await n('lu_state'), await n('journey'), await n('day_ledger'), await n('readiness_snapshot'), await n('quiz'), await n('quiz_response'), seq];
    };
    t.clock.set(middayOf(5)); // missed days: a read must not open or close them
    const before_ = await count();
    await get(token);
    await get(fresh);
    assert.deepEqual(await count(), before_);
  });

  it('requires authentication, a registered student and an active journey', async () => {
    assert.equal((await call(t.app, 'GET', URL_, 'bad-token')).status, 401);
    assert.equal((await call(t.app, 'GET', URL_, await t.token('dev|progress-unregistered'))).status, 403);
    const noJourney = await t.token('dev|progress-no-journey');
    assert.equal((await call(t.app, 'POST', '/api/me', noJourney, { timezone: 'Asia/Kolkata' })).status, 200);
    assert.equal((await call(t.app, 'GET', URL_, noJourney)).status, 404);
  });
});
