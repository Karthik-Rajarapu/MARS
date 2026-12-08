/**
 * Q-39 (D-25 §2) on real PostgreSQL: a learning unit is loggable only if its syllabus version has at least one L1
 * question for it. The flag is derived by the catalog, exposed on the syllabus view, and enforced by the log command.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SyllabusView } from '@mars/contracts';
import { ingestFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { loadCatalog } from '../src/services/catalog.ts';
import { call, createTestApp, TestClock, type TestApp } from './support/harness.ts';
import { enrol, FIXTURE, journeyIdOf, logBody, middayOf } from './support/workflow.ts';

const HASH = 'lu.alg.hashing';
const SOON = 'lu.alg.coming-soon';
const SOON_TITLE = 'Amortised analysis';
const VERSION = 'gate-cse-dev-2026.1-q39-test';
/** The coming-soon unit shares the hashing unit's topic. */
const TOPIC = FIXTURE.learningUnits.find((u) => u.id === HASH)!.topicIds[0]!;

/** The dev fixture plus one unit that has an L2 practice question but no L1 question, under its own version id. */
function fixtureWithComingSoonUnit(): ReferenceFixture {
  const practice = FIXTURE.questionSources.find((s) => s.type === 'practice_material' && !s.aiGenerated)!;
  return {
    ...FIXTURE,
    syllabusVersion: { ...FIXTURE.syllabusVersion, id: VERSION, label: `${FIXTURE.syllabusVersion.label} (Q-39 test)` },
    learningUnits: [...FIXTURE.learningUnits, { id: SOON, title: SOON_TITLE, description: 'Aggregate and potential-method analysis.', topicIds: [TOPIC] }],
    questions: [
      ...FIXTURE.questions,
      { id: 'q39.soon.l2', sourceId: practice.id, learningUnitIds: [SOON], level: 2, durationSeconds: 90, points: 1, stem: 'A dynamic array doubles when full. Amortised cost of append?', options: ['O(1)', 'O(n)', 'O(log n)', 'O(n log n)'], answer: 0 },
    ],
  };
}

describe('Q-39 loggable learning units (D-25 §2, LOG-03)', () => {
  let t: TestApp;
  let token: string;

  before(async () => {
    t = await createTestApp({ clock: new TestClock(middayOf(0)) });
    assert.equal(await ingestFixture(t.database.handle.db, fixtureWithComingSoonUnit()), 'loaded');
    token = await enrol(t, 'q39-student');
  });
  after(async () => {
    await t.close();
  });

  async function nothingWritten(): Promise<void> {
    const db = t.database.handle.db;
    const journeyId = await journeyIdOf(t, token);
    const sessions = await db.selectFrom('learning_session').select((e) => e.fn.countAll<string>().as('n')).where('journey_id', '=', journeyId).executeTakeFirstOrThrow();
    const states = await db.selectFrom('lu_state').select((e) => e.fn.countAll<string>().as('n')).where('journey_id', '=', journeyId).executeTakeFirstOrThrow();
    const journey = await db.selectFrom('journey').select(['next_event_seq']).where('id', '=', journeyId).executeTakeFirstOrThrow();
    assert.equal(Number(sessions.n), 0, 'no learning session is recorded');
    assert.equal(Number(states.n), 0, 'no LU state is created');
    assert.equal(journey.next_event_seq, 1, 'no event sequence number is used');
  }

  it('Q-39: the catalog marks a unit with no L1 questions not loggable and every other unit loggable', async () => {
    const catalog = await loadCatalog(t.database.handle.db, VERSION);
    assert.equal(catalog.units.get(SOON)!.loggable, false);
    for (const u of FIXTURE.learningUnits) assert.equal(catalog.units.get(u.id)!.loggable, true, u.id);
  });

  it('Q-39: the syllabus view exposes loggable on each learning unit', async () => {
    const r = await call(t.app, 'GET', '/api/journey/syllabus', token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const units = (r.body as SyllabusView).chapters.flatMap((c) => c.topics.flatMap((tp) => tp.learningUnits));
    assert.equal(units.find((u) => u.id === SOON)!.loggable, false);
    assert.ok(units.filter((u) => u.id !== SOON).every((u) => u.loggable));
  });

  it('Q-39: logging a non-loggable unit returns 422 unit_not_loggable and writes nothing', async () => {
    const r = await call(t.app, 'POST', '/api/journey/learning-sessions', token, { ...logBody([SOON]), topicIds: [TOPIC] }, { 'idempotency-key': 'q39-soon-only' });
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.body.error, 'unit_not_loggable');
    await nothingWritten();
  });

  it('Q-39: a log mixing a loggable and a non-loggable unit is rejected whole, naming the unit to remove', async () => {
    const r = await call(t.app, 'POST', '/api/journey/learning-sessions', token, { ...logBody([HASH, SOON]), topicIds: [TOPIC] }, { 'idempotency-key': 'q39-mixed' });
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.body.error, 'unit_not_loggable');
    assert.match(r.body.message as string, new RegExp(SOON_TITLE), 'the message names the non-loggable unit');
    assert.doesNotMatch(r.body.message as string, /Hashing/i, 'and not the loggable one');
    await nothingWritten();
  });

  it('Q-39: the loggable unit alone is then accepted', async () => {
    const r = await call(t.app, 'POST', '/api/journey/learning-sessions', token, logBody([HASH]), { 'idempotency-key': 'q39-hash-only' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
});
