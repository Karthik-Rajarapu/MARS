/**
 * Reference-data ingestion (D-09 §3.1, D-25, D-27). A versioned fixture is validated in full, then loaded in one
 * transaction. A syllabus version is immutable: loading the same version again is a no-op when the content is
 * identical and is rejected when it differs.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseLocalDate } from '@mars/core';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../db/schema.ts';

export const GATE_CSE_DEV_FIXTURE = fileURLToPath(new URL('../../reference/gate-cse/gate-cse-dev-2026.1.json', import.meta.url));

export interface ReferenceFixture {
  readonly formatVersion: 1;
  readonly exam: { readonly id: string; readonly name: string; readonly authority: string };
  readonly syllabusVersion: {
    readonly id: string;
    readonly label: string;
    readonly effectiveOn: string;
    readonly sourceNote: string;
    /** Q-49: when declared, every question's duration is set by its level. Required for a version with official PYQs. */
    readonly questionDurationRule?: 'Q-49';
  };
  readonly chapters: readonly { readonly id: string; readonly title: string; readonly topics: readonly { readonly id: string; readonly title: string }[] }[];
  readonly learningUnits: readonly { readonly id: string; readonly title: string; readonly description: string; readonly topicIds: readonly string[] }[];
  readonly questionSources: readonly {
    readonly id: string;
    readonly type: 'official_pyq' | 'trusted_database' | 'practice_material';
    readonly name: string;
    readonly authority: string;
    readonly aiGenerated: boolean;
    readonly note: string;
  }[];
  readonly questions: readonly {
    readonly id: string;
    readonly sourceId: string;
    readonly learningUnitIds: readonly string[];
    readonly level: 1 | 2 | 3 | 4;
    readonly durationSeconds: number;
    readonly points: number;
    readonly stem: string;
    readonly options: readonly string[];
    readonly answer: number;
    readonly difficulty?: number;
    readonly examEquivalent?: boolean;
    readonly officialPyq?: boolean;
  }[];
}

export class ReferenceDataError extends Error {
  override readonly name = 'ReferenceDataError';
}

function fail(message: string): never {
  throw new ReferenceDataError(message);
}

function unique(ids: readonly string[], what: string): Set<string> {
  const set = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0) fail(`${what} has an empty id`);
    if (set.has(id)) fail(`${what} id "${id}" appears twice`);
    set.add(id);
  }
  return set;
}

/** Q-38: an official PYQ's marks decide its level and points (its duration follows Q-49). */
const PYQ_LEVEL_BY_MARKS: Readonly<Record<number, 3 | 4>> = { 1: 3, 2: 4 };

function checkPyqMarks(q: ReferenceFixture['questions'][number]): void {
  const level = PYQ_LEVEL_BY_MARKS[q.points];
  if (level === undefined) fail(`Question ${q.id}: an official PYQ is worth 1 or 2 marks, so its points must be 1 or 2, not ${q.points} (Q-38)`);
  if (q.level !== level) fail(`Question ${q.id}: a ${q.points}-mark official PYQ is L${level}, not L${q.level} (Q-38, D-03 §4)`);
}

/** Q-49: a question's duration is set by its level (planning estimates for the D-26 budget, TIME-01). */
export const Q49_SECONDS_BY_LEVEL: Readonly<Record<number, number>> = { 1: 20, 2: 40, 3: 120, 4: 180 };

function checkQ49Duration(q: ReferenceFixture['questions'][number]): void {
  const seconds = Q49_SECONDS_BY_LEVEL[q.level];
  if (seconds === undefined) return; // an invalid level is reported by its own check
  if (q.durationSeconds !== seconds) fail(`Question ${q.id}: an L${q.level} question lasts ${seconds} s, not ${q.durationSeconds} s (Q-49)`);
}

/** Every rule the database and the core rely on, checked before anything is written. */
export function validateFixture(f: ReferenceFixture): void {
  if (f.formatVersion !== 1) fail('Unsupported fixture formatVersion');
  parseLocalDate(f.syllabusVersion.effectiveOn);
  const durationRule = f.syllabusVersion.questionDurationRule;
  if (durationRule !== undefined && durationRule !== 'Q-49') fail(`Syllabus version ${f.syllabusVersion.id}: unknown questionDurationRule ${JSON.stringify(durationRule)} (Q-49 is the only rule)`);
  const q49 = durationRule === 'Q-49';
  if (f.chapters.length === 0) fail('A syllabus needs at least one chapter');
  unique(f.chapters.map((c) => c.id), 'Chapter');
  for (const c of f.chapters) if (c.topics.length === 0) fail(`Chapter ${c.id} has no topics (SYL-01)`);
  const topics = unique(f.chapters.flatMap((c) => c.topics.map((t) => t.id)), 'Topic');
  const units = unique(f.learningUnits.map((u) => u.id), 'Learning unit');
  for (const u of f.learningUnits) {
    if (u.topicIds.length === 0) fail(`Learning unit ${u.id} maps to no topic (MODE-03)`);
    for (const t of u.topicIds) if (!topics.has(t)) fail(`Learning unit ${u.id} maps to unknown topic ${t}`);
  }
  const sources = new Map(f.questionSources.map((s) => [s.id, s]));
  unique(f.questionSources.map((s) => s.id), 'Question source');
  unique(f.questions.map((q) => q.id), 'Question');
  for (const q of f.questions) {
    const source = sources.get(q.sourceId) ?? fail(`Question ${q.id} has unknown source ${q.sourceId}`);
    if (source.aiGenerated) fail(`Question ${q.id}: AI-generated questions are excluded from Exam Prep (QS-05)`);
    if (q.officialPyq === true && source.type !== 'official_pyq') fail(`Question ${q.id} is labelled PYQ without an official PYQ source (QS-02, QS-03)`);
    if (source.type === 'official_pyq' && q.officialPyq !== true) fail(`Question ${q.id} comes from an official PYQ source but is not labelled as one`);
    if (q.officialPyq === true) {
      checkPyqMarks(q);
      // Q-38's 120 s per mark is retired, so a version holding PYQs must time them by Q-49.
      if (!q49) fail(`Question ${q.id}: a version with official PYQs must declare questionDurationRule "Q-49" (Q-49)`);
    }
    if (q.examEquivalent === true && source.type !== 'trusted_database') fail(`Question ${q.id}: only trusted questions can be exam-equivalent (C-06)`);
    if (![1, 2, 3, 4].includes(q.level)) fail(`Question ${q.id} has invalid level ${q.level}`);
    if (q.learningUnitIds.length === 0) fail(`Question ${q.id} maps to no learning unit`);
    unique(q.learningUnitIds, `Question ${q.id} unit`);
    for (const u of q.learningUnitIds) if (!units.has(u)) fail(`Question ${q.id} maps to unknown unit ${u}`);
    if (q.options.length < 2 || q.options.length > 10) fail(`Question ${q.id} needs 2-10 options`);
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) fail(`Question ${q.id} has an invalid answer index`);
    if (!Number.isInteger(q.durationSeconds) || q.durationSeconds <= 0) fail(`Question ${q.id} needs a positive duration`);
    if (q49) checkQ49Duration(q);
    if (!(q.points > 0)) fail(`Question ${q.id} needs positive points`);
    if (q.difficulty !== undefined && !(q.difficulty >= 0 && q.difficulty <= 1)) fail(`Question ${q.id} difficulty must be in [0, 1]`);
  }
}

export function contentHash(f: ReferenceFixture): string {
  return createHash('sha256').update(JSON.stringify(f)).digest('hex');
}

export async function readFixture(path: string): Promise<ReferenceFixture> {
  return JSON.parse(await readFile(path, 'utf8')) as ReferenceFixture;
}

export type IngestOutcome = 'loaded' | 'unchanged';

export async function ingestFixture(db: Kysely<Database>, f: ReferenceFixture): Promise<IngestOutcome> {
  validateFixture(f);
  const hash = contentHash(f);
  const sv = f.syllabusVersion;
  return db.transaction().execute(async (trx) => {
    // Serialize concurrent ingestions of reference data.
    await sql`SELECT pg_advisory_xact_lock(4172027)`.execute(trx);
    const existing = await trx.selectFrom('syllabus_version').select(['content_hash']).where('id', '=', sv.id).executeTakeFirst();
    if (existing !== undefined) {
      if (existing.content_hash !== hash) throw new ReferenceDataError(`Syllabus version ${sv.id} is already loaded with different content; publish a new version instead`);
      return 'unchanged';
    }
    const exam = await trx.selectFrom('exam').select(['id']).where('id', '=', f.exam.id).executeTakeFirst();
    if (exam === undefined) {
      await trx.insertInto('exam').values({ id: f.exam.id, name: f.exam.name, authority: f.exam.authority, active_syllabus_version_id: sv.id }).execute();
    } else {
      // SYL-04: the newly loaded version becomes the active one.
      await trx.updateTable('exam').set({ active_syllabus_version_id: sv.id, name: f.exam.name, authority: f.exam.authority }).where('id', '=', f.exam.id).execute();
    }
    await trx.insertInto('syllabus_version').values({ id: sv.id, exam_id: f.exam.id, label: sv.label, effective_on: sv.effectiveOn, source_note: sv.sourceNote, content_hash: hash }).execute();
    for (const [ci, c] of f.chapters.entries()) {
      await trx.insertInto('chapter').values({ id: c.id, syllabus_version_id: sv.id, title: c.title, ord: ci, first_appeared_on: sv.effectiveOn }).execute();
      for (const [ti, t] of c.topics.entries()) {
        await trx.insertInto('topic').values({ id: t.id, chapter_id: c.id, syllabus_version_id: sv.id, title: t.title, ord: ti, first_appeared_on: sv.effectiveOn }).execute();
      }
    }
    for (const [ui, u] of f.learningUnits.entries()) {
      await trx.insertInto('learning_unit').values({ id: u.id, syllabus_version_id: sv.id, title: u.title, description: u.description, ord: ui }).execute();
      for (const t of u.topicIds) await trx.insertInto('learning_unit_topic').values({ learning_unit_id: u.id, topic_id: t }).execute();
    }
    for (const s of f.questionSources) {
      await trx
        .insertInto('question_source')
        .values({ id: s.id, type: s.type, name: s.name, authority: s.authority, ai_generated: s.aiGenerated, note: s.note })
        .onConflict((oc) => oc.column('id').doNothing())
        .execute();
    }
    for (const [qi, q] of f.questions.entries()) {
      await trx
        .insertInto('question')
        .values({
          id: q.id,
          syllabus_version_id: sv.id,
          source_id: q.sourceId,
          stem: q.stem,
          options: JSON.stringify(q.options),
          answer_option: q.answer,
          level: q.level,
          exam_equivalent: q.examEquivalent ?? false,
          is_official_pyq: q.officialPyq ?? false,
          difficulty: q.difficulty ?? null,
          duration_seconds: q.durationSeconds,
          points: q.points,
          ord: qi,
        })
        .execute();
      for (const u of q.learningUnitIds) await trx.insertInto('question_learning_unit').values({ question_id: q.id, learning_unit_id: u }).execute();
    }
    return 'loaded';
  });
}
