/**
 * Q-41 keyword suggestions: the pure matcher (no database), plus the evaluation set against the real GATE CSE 2027.1
 * keyword file. The evaluation prints top-1 and top-3 accuracy and asserts no threshold yet.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { KeywordSuggester, MAX_SUGGESTIONS, stemToken, type KeywordFile, type SuggestUnit } from '../src/services/suggest.ts';
import { FIXTURE as DEV } from './support/workflow.ts';

const REF = (name: string) => fileURLToPath(new URL(`../reference/gate-cse/${name}`, import.meta.url));
const F = await readFixture(REF('gate-cse-2027.1.json'));
const KEYWORDS = JSON.parse(await readFile(REF('gate-cse-2027.1.keywords.json'), 'utf8')) as KeywordFile;
const P = 'gate-cse-2027.1.lu.';

/** The catalog's rule for loggable (Q-39): at least one L1 question. Titles resolved as the catalog does. */
function unitsOf(f: ReferenceFixture): SuggestUnit[] {
  const topic = new Map(f.chapters.flatMap((c) => c.topics.map((t) => [t.id, { title: t.title, chapter: c.title }] as const)));
  return f.learningUnits.map((u) => ({
    id: u.id,
    title: u.title,
    description: u.description,
    chapterTitle: topic.get(u.topicIds[0]!)?.chapter ?? '',
    topicIds: u.topicIds,
    topicTitles: u.topicIds.map((id) => topic.get(id)?.title ?? id),
    loggable: f.questions.some((q) => q.level === 1 && q.learningUnitIds.includes(u.id)),
  }));
}

const UNITS = unitsOf(F);
const suggester = new KeywordSuggester();
const ids = (text: string) => suggester.suggest(text, UNITS, KEYWORDS).map((s) => s.unitId);

describe('Q-41 keyword matcher', () => {
  it('maps study logs to units', () => {
    assert.equal(ids('dijkstra and bellman ford')[0], `${P}alg.traversal-shortest-paths`);
    assert.equal(ids('subnetting and CIDR')[0], `${P}cn.ipv4`);
    assert.deepEqual(ids('kruskal prim').slice(0, 1), [`${P}alg.mst`]);
  });

  it('suggests a non-loggable unit but flags it (Q-39)', () => {
    const [first] = suggester.suggest('studied deadlock, banker algorithm and resource allocation graph', UNITS, KEYWORDS);
    assert.equal(first?.unitId, `${P}os.deadlock`);
    assert.equal(first?.loggable, false);
    assert.ok(first!.matched.length > 0 && first!.chapterTitle !== '' && first!.topicTitles.length > 0);
  });

  it('returns nothing for gibberish and for empty text', () => {
    assert.deepEqual(ids('asdf qwerty zzzz'), []);
    assert.deepEqual(ids('   !!! ...  '), []);
  });

  it('ignores case and punctuation', () => {
    assert.deepEqual(ids('DIJKSTRA, & Bellman-Ford!!'), ids('dijkstra and bellman ford'));
  });

  it('matches whole words only, and multi-word keywords as phrases', () => {
    assert.deepEqual(ids('primary school'), []); // "prim" is not in "primary"
    assert.ok(ids('minimum spanning tree').includes(`${P}alg.mst`));
  });

  it('tolerates plurals on either side and drops apostrophes', () => {
    assert.equal(ids('kruskals vs prims')[0], `${P}alg.mst`);
    assert.ok(ids('functional dependencies').includes(`${P}db.keys-dependencies`));
    assert.ok(ids('regular expressions').includes(`${P}toc.regular-expressions`));
    assert.deepEqual(ids("kruskal's"), ids('kruskal'));
    assert.equal(stemToken('queries'), 'query');
    assert.equal(stemToken('classes'), 'class');
    assert.equal(stemToken('types'), stemToken('type'));
    assert.equal(stemToken('analysis'), 'analysis');
    assert.deepEqual(ids('primary school'), []); // stemming never trims a word into a different one
  });

  it('returns at most 5, best first, ties broken by unit id', () => {
    const many = suggester.suggest('discrete mathematics', UNITS, KEYWORDS);
    assert.equal(many.length, MAX_SUGGESTIONS);
    assert.deepEqual(many.map((s) => s.unitId), [...many.map((s) => s.unitId)].sort());
    assert.deepEqual(suggester.suggest('discrete mathematics', [...UNITS].reverse(), KEYWORDS), many);
  });

  it('falls back to titles and descriptions when a version has no keyword file', () => {
    const dev = unitsOf(DEV);
    const hashing = dev.find((u) => u.id === 'lu.alg.hashing')!;
    const out = suggester.suggest(`revised ${hashing.title.toLowerCase()}`, dev, null);
    assert.equal(out[0]?.unitId, hashing.id);
    assert.deepEqual(suggester.suggest('asdf qwerty', dev, null), []);
  });
});

interface EvalCase {
  readonly author: 'independent' | 'owner' | 'claude';
  readonly text: string;
  readonly expected: readonly string[];
}

describe('Q-41 evaluation set (prints accuracy; no threshold yet)', () => {
  it('reports top-1 and top-3 accuracy', async () => {
    const cases = (JSON.parse(await readFile(fileURLToPath(new URL('./fixtures/log-suggest-eval.json', import.meta.url)), 'utf8')) as { cases: EvalCase[] }).cases;
    const known = new Set(UNITS.map((u) => u.id));
    const rows = cases.map((c) => {
      assert.ok(c.expected.length > 0 && c.expected.every((e) => known.has(e)), `unknown unit id in "${c.text}"`);
      const got = ids(c.text);
      return { c, top1: got.length > 0 && c.expected.includes(got[0]!), top3: got.slice(0, 3).some((g) => c.expected.includes(g)), got };
    });
    const pct = (xs: typeof rows) => (xs.length === 0 ? 'n/a' : `top-1 ${xs.filter((r) => r.top1).length}/${xs.length} (${Math.round((100 * xs.filter((r) => r.top1).length) / xs.length)}%), top-3 ${xs.filter((r) => r.top3).length}/${xs.length} (${Math.round((100 * xs.filter((r) => r.top3).length) / xs.length)}%)`);
    console.log(`Q-41 eval, all ${rows.length}: ${pct(rows)}`);
    for (const a of ['independent', 'owner', 'claude'] as const) console.log(`Q-41 eval, ${a}-written: ${pct(rows.filter((r) => r.c.author === a))}`);
    for (const r of rows.filter((r) => !r.top3)) console.log(`  MISS top-3: "${r.c.text}" expected ${r.c.expected.join(',')} got ${r.got.slice(0, 3).join(',') || '(none)'}`);
    assert.ok(rows.length > 0);
  });
});
