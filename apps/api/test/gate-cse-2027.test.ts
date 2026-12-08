/**
 * The GATE CSE 2027.1 syllabus version (Q-41, Q-42, Q-39, SYL-04, JRN-03) on real PostgreSQL. The fixture is ingested
 * into a throwaway database after the development fixture, as it would be on a database that already holds it.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { SyllabusView } from '@mars/contracts';
import { ingestFixture, readFixture, validateFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { loadCatalog } from '../src/services/catalog.ts';
import { call, createTestApp, TestClock, type TestApp } from './support/harness.ts';
import { enrol, FIXTURE as DEV } from './support/workflow.ts';

const VERSION = 'gate-cse-2027.1';
const PREFIX = `${VERSION}.`;
const dir = new URL('../reference/gate-cse/', import.meta.url);
const F: ReferenceFixture = await readFixture(fileURLToPath(new URL(`${VERSION}.json`, dir)));
const KEYWORDS = JSON.parse(await readFile(new URL(`${VERSION}.keywords.json`, dir), 'utf8')) as { syllabusVersionId: string; units: Record<string, string[]> };

/** Today (Tuesday) and the stage-demo Thursday, at 14:30 in Asia/Kolkata. */
const TODAY = '2026-12-08';
const DEMO_THURSDAY = '2026-12-10';
const at = (day: string) => `${day}T09:00:00Z`;

/** Topics and learning units per chapter, in syllabus order (GATE CS sections 1-10). */
const EXPECTED: readonly [string, number, number][] = [
  ['Engineering Mathematics', 10, 20],
  ['Digital Logic', 4, 6],
  ['Computer Organization and Architecture', 5, 9],
  ['Programming and Data Structures', 3, 6],
  ['Algorithms', 4, 7],
  ['Theory of Computation', 4, 8],
  ['Compiler Design', 4, 7],
  ['Operating System', 5, 9],
  ['Databases', 5, 9],
  ['Computer Networks', 7, 9],
];

/** Development-fixture unit id -> its 2027.1 id: every Algorithms and CN unit is carried over. */
const carried = (devId: string) => `${PREFIX}${devId}`;

/** Section 1 sub-headings are not in topic titles, so they are keywords of every unit under them. */
const SUB_HEADINGS: Record<string, string> = {
  'em.logic': 'discrete mathematics',
  'em.sets': 'discrete mathematics',
  'em.monoids-groups': 'discrete mathematics',
  'em.graphs': 'discrete mathematics',
  'em.combinatorics': 'discrete mathematics',
  'em.linear-algebra': 'linear algebra',
  'em.calculus': 'calculus',
  'em.distributions': 'probability',
  'em.descriptive-statistics': 'probability',
  'em.conditional-probability': 'probability',
};

describe('GATE CSE 2027.1 syllabus version', () => {
  let t: TestApp;

  before(async () => {
    t = await createTestApp({ clock: new TestClock(at(TODAY)) });
    assert.equal(await ingestFixture(t.database.handle.db, DEV), 'loaded');
    assert.equal(await ingestFixture(t.database.handle.db, F), 'loaded');
  });
  after(async () => {
    await t.close();
  });

  it('validates, and loading it again is a no-op (D-09 §3.1)', async () => {
    validateFixture(F);
    assert.equal(await ingestFixture(t.database.handle.db, F), 'unchanged');
  });

  it('Q-42: ten GATE CS sections as chapters with the expected topic and unit counts, and no General Aptitude', async () => {
    const db = t.database.handle.db;
    const chapters = await db.selectFrom('chapter').select(['id', 'title']).where('syllabus_version_id', '=', VERSION).orderBy('ord').execute();
    const topics = await db.selectFrom('topic').select(['id', 'chapter_id']).where('syllabus_version_id', '=', VERSION).execute();
    const links = await db
      .selectFrom('learning_unit_topic')
      .innerJoin('learning_unit', 'learning_unit.id', 'learning_unit_topic.learning_unit_id')
      .select(['learning_unit_topic.learning_unit_id as unit', 'learning_unit_topic.topic_id as topic'])
      .where('learning_unit.syllabus_version_id', '=', VERSION)
      .execute();
    const chapterOf = new Map(topics.map((tp) => [tp.id, tp.chapter_id]));
    const actual = chapters.map((c) => [
      c.title,
      topics.filter((tp) => tp.chapter_id === c.id).length,
      new Set(links.filter((l) => chapterOf.get(l.topic) === c.id).map((l) => l.unit)).size,
    ]);
    assert.deepEqual(actual, EXPECTED);
    assert.equal(topics.length, 51);
    const units = await db.selectFrom('learning_unit').select((e) => e.fn.countAll<string>().as('n')).where('syllabus_version_id', '=', VERSION).executeTakeFirstOrThrow();
    assert.equal(Number(units.n), 90);
    assert.ok(!chapters.some((c) => /aptitude/i.test(c.title)), 'General Aptitude is excluded (Q-42)');
  });

  it('every topic has a unit; outside Algorithms and Computer Networks every topic has 1-3 units', () => {
    for (const c of F.chapters) {
      for (const tp of c.topics) {
        const n = F.learningUnits.filter((u) => u.topicIds.includes(tp.id)).length;
        assert.ok(n >= 1, `${tp.id} has a unit`);
        if (c.id !== `${PREFIX}alg` && c.id !== `${PREFIX}cn`) assert.ok(n <= 3, `${tp.id} has at most 3 units`);
      }
    }
  });

  it('every chapter, topic, unit and question id carries the version prefix', () => {
    const ids = [...F.chapters.flatMap((c) => [c.id, ...c.topics.map((tp) => tp.id)]), ...F.learningUnits.map((u) => u.id), ...F.questions.map((q) => q.id)];
    assert.deepEqual(ids.filter((id) => !id.startsWith(PREFIX)), []);
  });

  it('carries over every development unit and question with identical content and source, and no PYQ (QS-02, QS-03)', () => {
    for (const u of DEV.learningUnits) {
      const copy = F.learningUnits.find((x) => x.id === carried(u.id));
      assert.ok(copy, `${u.id} is carried over`);
      assert.deepEqual([copy.title, copy.description], [u.title, u.description]);
    }
    assert.equal(F.questions.length, DEV.questions.length);
    for (const q of DEV.questions) {
      const copy = F.questions.find((x) => x.id === carried(q.id));
      assert.ok(copy, `${q.id} is carried over`);
      assert.deepEqual(copy, { ...q, id: carried(q.id), learningUnitIds: q.learningUnitIds.map(carried) });
    }
    assert.deepEqual(F.questionSources, DEV.questionSources);
    assert.ok(F.questions.every((q) => q.officialPyq !== true));
    assert.ok(F.questionSources.every((s) => s.type !== 'official_pyq'));
  });

  it('Q-39: only the Algorithms units and the original Computer Networks units are loggable', async () => {
    const catalog = await loadCatalog(t.database.handle.db, VERSION);
    const loggable = [...catalog.units.values()].filter((u) => u.loggable).map((u) => u.id).sort();
    assert.deepEqual(loggable, DEV.learningUnits.map((u) => carried(u.id)).sort());
    assert.equal(catalog.units.size - loggable.length, 79, 'every new unit shows "questions coming soon"');
  });

  it('Q-41: the keyword file covers exactly the units, with 5-10 unique lowercase keywords each', () => {
    assert.equal(KEYWORDS.syllabusVersionId, VERSION);
    assert.deepEqual(Object.keys(KEYWORDS.units).sort(), F.learningUnits.map((u) => u.id).sort());
    for (const [id, words] of Object.entries(KEYWORDS.units)) {
      assert.ok(words.length >= 5 && words.length <= 10, `${id} has 5-10 keywords`);
      assert.equal(new Set(words).size, words.length, `${id} has no duplicate keyword`);
      for (const w of words) assert.ok(w.trim() === w && w.length > 0 && w === w.toLowerCase(), `${id}: "${w}" is a trimmed lowercase keyword`);
    }
  });

  it('Q-41: every unit under a Section 1 sub-heading has that sub-heading as a keyword', () => {
    let checked = 0;
    for (const u of F.learningUnits) {
      const heading = SUB_HEADINGS[u.topicIds[0]!.slice(PREFIX.length)];
      if (heading === undefined) continue;
      assert.ok(KEYWORDS.units[u.id]!.includes(heading), `${u.id} has keyword "${heading}"`);
      checked++;
    }
    assert.equal(checked, 20, 'all Engineering Mathematics units are covered');
  });

  it('SYL-04: a journey started today, and one started on the demo Thursday, land on this version', async () => {
    for (const [day, name] of [
      [TODAY, 'gate-2027-today'],
      [DEMO_THURSDAY, 'gate-2027-thursday'],
    ] as const) {
      t.clock.set(at(day));
      const token = await enrol(t, name);
      const me = await call(t.app, 'GET', '/api/me', token);
      assert.equal(me.body.journey.syllabusVersionId, VERSION);
      assert.equal(me.body.journey.startedOn, day);
      assert.ok(F.syllabusVersion.effectiveOn <= day, 'the version is in effect on the start day');
      const syllabus = await call(t.app, 'GET', '/api/journey/syllabus', token);
      assert.equal(syllabus.status, 200);
      assert.equal((syllabus.body as SyllabusView).chapters.length, 10);
      const dashboard = await call(t.app, 'GET', '/api/journey/dashboard', token);
      assert.equal(dashboard.status, 200, JSON.stringify(dashboard.body));
    }
  });
});
