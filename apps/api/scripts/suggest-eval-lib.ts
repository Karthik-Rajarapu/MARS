/**
 * Q-41 evaluation helpers shared by test/suggest.test.ts (keyword matcher, every test run) and scripts/suggest-eval.ts
 * (keyword matcher next to Gemini, by hand only). Pure apart from reading the fixture files.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import type { KeywordFile, SuggestUnit } from '../src/services/suggest.ts';

export const EVAL_AUTHORS = ['independent', 'owner', 'claude'] as const;
export type EvalAuthor = (typeof EVAL_AUTHORS)[number];

export interface EvalCase {
  readonly author: EvalAuthor;
  readonly text: string;
  readonly expected: readonly string[];
}

export interface EvalRow {
  readonly c: EvalCase;
  readonly got: readonly string[];
  readonly top1: boolean;
  readonly top3: boolean;
}

const REF = (name: string) => fileURLToPath(new URL(`../reference/gate-cse/${name}`, import.meta.url));

export async function loadEvalCases(): Promise<EvalCase[]> {
  const path = fileURLToPath(new URL('../test/fixtures/log-suggest-eval.json', import.meta.url));
  return (JSON.parse(await readFile(path, 'utf8')) as { cases: EvalCase[] }).cases;
}

/** The catalog's units as the suggester sees them: loggable per Q-39 (at least one L1 question), titles resolved. */
export function unitsOf(f: ReferenceFixture): SuggestUnit[] {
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

/** GATE CSE 2027.1: its fixture, units and keyword file. */
export async function loadGateCse2027(): Promise<{ fixture: ReferenceFixture; units: SuggestUnit[]; keywords: KeywordFile }> {
  const fixture = await readFixture(REF('gate-cse-2027.1.json'));
  const keywords = JSON.parse(await readFile(REF('gate-cse-2027.1.keywords.json'), 'utf8')) as KeywordFile;
  return { fixture, units: unitsOf(fixture), keywords };
}

export function scoreCase(c: EvalCase, got: readonly string[]): EvalRow {
  return { c, got, top1: got.length > 0 && c.expected.includes(got[0]!), top3: got.slice(0, 3).some((g) => c.expected.includes(g)) };
}

export interface Accuracy {
  readonly n: number;
  readonly top1: number;
  readonly top3: number;
}

export function accuracy(rows: readonly EvalRow[]): Accuracy {
  return { n: rows.length, top1: rows.filter((r) => r.top1).length, top3: rows.filter((r) => r.top3).length };
}

/** "all" plus one entry per author group. */
export function byGroup(rows: readonly EvalRow[]): Array<{ group: string; acc: Accuracy }> {
  return [{ group: 'all', acc: accuracy(rows) }, ...EVAL_AUTHORS.map((a) => ({ group: a, acc: accuracy(rows.filter((r) => r.c.author === a)) }))];
}

export const ratio = (hits: number, n: number): string => (n === 0 ? 'n/a' : `${hits}/${n} (${Math.round((100 * hits) / n)}%)`);
