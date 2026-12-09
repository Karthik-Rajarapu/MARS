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

/** The official PYQs (Q-38, Q-40 as amended) and, per unit, how many are worth 1 mark (L3) and 2 marks (L4). */
const PYQS = F.questions.filter((q) => q.officialPyq === true);
const PYQ_COUNTS: Record<string, [number, number]> = {
  'lu.alg.asymptotics': [5, 5],
  'lu.alg.binary-search-sorting': [2, 2],
  'lu.alg.hashing': [1, 3],
  'lu.alg.dynamic-programming': [2, 2],
  'lu.alg.traversal-shortest-paths': [2, 2],
  'lu.alg.mst': [2, 2],
  'lu.cn.ipv4': [3, 2],
  'lu.cn.tcp': [3, 2],
  'lu.cn.layering': [2, 1],
};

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

  it('carries over every development unit and question with identical content and source (durations retimed by Q-49); every other question is a PYQ (QS-02, QS-03)', () => {
    for (const u of DEV.learningUnits) {
      const copy = F.learningUnits.find((x) => x.id === carried(u.id));
      assert.ok(copy, `${u.id} is carried over`);
      assert.deepEqual([copy.title, copy.description], [u.title, u.description]);
    }
    for (const q of DEV.questions) {
      const copy = F.questions.find((x) => x.id === carried(q.id));
      assert.ok(copy, `${q.id} is carried over`);
      const q49 = ({ 1: 20, 2: 40, 3: 120, 4: 180 } as const)[q.level];
      assert.deepEqual(copy, { ...q, id: carried(q.id), learningUnitIds: q.learningUnitIds.map(carried), durationSeconds: q49 });
    }
    const practice = F.questions.filter((q) => q.officialPyq !== true);
    assert.equal(practice.length, DEV.questions.length, 'the only practice questions are the carried development ones');
    assert.deepEqual(F.questionSources.filter((s) => s.type !== 'official_pyq'), DEV.questionSources);
  });

  it('total question count: 55 carried practice questions and 43 official PYQs', () => {
    assert.equal(F.questions.length, 98);
    assert.equal(PYQS.length, 43);
  });

  it('Q-38: every PYQ is 1 or 2 marks, L3 for 1 mark and L4 for 2', () => {
    for (const q of PYQS) {
      assert.ok(q.points === 1 || q.points === 2, `${q.id} is worth 1 or 2 marks`);
      assert.equal(q.level, q.points === 1 ? 3 : 4, `${q.id} level`);
    }
  });

  it('Q-49: the version declares the rule and every question lasts L1 20 s, L2 40 s, L3 120 s, L4 180 s', () => {
    assert.equal(F.syllabusVersion.questionDurationRule, 'Q-49');
    const seconds = { 1: 20, 2: 40, 3: 120, 4: 180 } as const;
    for (const q of F.questions) assert.equal(q.durationSeconds, seconds[q.level], `${q.id} (L${q.level}) duration`);
  });

  it('Q-40: PYQs per unit, Algorithms and Computer Networks only, with the asymptotics exit unit at 3+ L3 and 3+ L4', () => {
    const counts: Record<string, [number, number]> = {};
    for (const q of PYQS) {
      assert.equal(q.learningUnitIds.length, 1, `${q.id} maps to one unit`);
      const unit = q.learningUnitIds[0]!.slice(PREFIX.length);
      counts[unit] ??= [0, 0];
      counts[unit][q.level === 3 ? 0 : 1]++;
    }
    assert.deepEqual(counts, PYQ_COUNTS);
    const [l3, l4] = counts['lu.alg.asymptotics']!;
    assert.ok(l3 >= 3 && l4 >= 3, 'the exit unit can be quizzed at L3 and L4 with PYQs alone');
  });

  it('Q-40: one official_pyq source per original paper, named with its origin, its note naming the compilation and its key', () => {
    const pyqSources = F.questionSources.filter((s) => s.type === 'official_pyq');
    assert.equal(pyqSources.length, 25);
    for (const s of pyqSources) {
      assert.equal(s.aiGenerated, false);
      const prepwiser = /^gate-cse-(\d{4})(?:-s(\d))?$/.exec(s.id);
      const book = /^gate-cse-(\d{4})-cn$/.exec(s.id);
      if (prepwiser) {
        const [, year, set] = prepwiser;
        assert.equal(s.name, `GATE CSE ${year}${set ? `, Set ${set}` : ''} (via PrepWiser)`);
        assert.match(s.note, /PrepWiser compilation/);
        assert.match(s.note, /compilation's key, used as given \(Q-40\)/);
      } else {
        assert.ok(book, `${s.id} is a PrepWiser or CN-book source id`);
        assert.equal(s.name, `GATE CSE ${book[1]} (via CN solved-paper book)`);
        assert.match(s.note, /GATE Solved Paper CS: Computer Network/);
        assert.match(s.note, /book's key, used as given \(Q-40\)/);
        assert.match(s.note, /b<n>/);
      }
    }
    for (const q of PYQS) {
      const m = /^gate-cse-2027\.1\.pyq\.(\d{4})(?:\.s(\d))?\.(?:q\d+|b\d+)$/.exec(q.id);
      assert.ok(m, `${q.id} follows gate-cse-2027.1.pyq.<year>[.s<set>].q<number> (b<n> for the CN book)`);
      const expected = q.id.includes('.b') ? `gate-cse-${m[1]}-cn` : `gate-cse-${m[1]}${m[2] ? `-s${m[2]}` : ''}`;
      assert.equal(q.sourceId, expected, `${q.id} comes from its own paper`);
    }
    assert.deepEqual(new Set(PYQS.map((q) => q.sourceId)), new Set(pyqSources.map((s) => s.id)), 'every PYQ source is used');
  });

  it('Q-40: the excluded questions are absent (flagged or doubtful keys, a misprinted option, dated conventions)', () => {
    for (const n of ['2012.b57', '2006.b20', '2008.b34', '2008.b38', '2010.b46', '2005.b17', '2007.b30']) {
      assert.ok(!F.questions.some((q) => q.id === `${PREFIX}pyq.${n}`), `${n} is excluded`);
    }
  });

  it('QS-02: every PYQ is labelled "Official PYQ (<source name>)" in the catalog', async () => {
    const catalog = await loadCatalog(t.database.handle.db, VERSION);
    for (const q of PYQS) {
      const name = F.questionSources.find((s) => s.id === q.sourceId)!.name;
      const loaded = catalog.questions.get(q.id);
      assert.ok(loaded, `${q.id} is loaded`);
      assert.equal(loaded.sourceLabel, `Official PYQ (${name})`);
      assert.equal(loaded.officialPyq, true);
    }
    for (const q of catalog.questions.values()) if (!q.officialPyq) assert.doesNotMatch(q.sourceLabel, /^Official PYQ/);
  });

  it('Q-39: only the Algorithms units and the original Computer Networks units are loggable; the L3/L4 PYQs change nothing', async () => {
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
