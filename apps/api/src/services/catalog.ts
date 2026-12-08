/**
 * The reference catalog of one syllabus version, loaded once and cached (versions are immutable, D-09 §3.1):
 * chapters, topics, curated LUs (D-25), questions, chapter importance (D-05) and bank availability (D-03 §3.6).
 */
import { computeImportance, PARAMETER_SET_V2, parseLocalDate, type ImportanceResult, type MasteryLevel, type QuestionSource, type TopicBankAvailability } from '@mars/core';
import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.ts';

export interface CatalogQuestion {
  readonly id: string;
  readonly stem: string;
  readonly options: readonly string[];
  readonly answer: number;
  readonly level: 1 | 2 | 3 | 4;
  readonly source: QuestionSource;
  readonly sourceLabel: string;
  readonly examEquivalent: boolean;
  readonly officialPyq: boolean;
  readonly difficulty: number | null;
  readonly durationSeconds: number;
  readonly points: number;
  readonly luIds: readonly string[];
  readonly topicIds: readonly string[];
}

export interface CatalogUnit {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly topicIds: readonly string[];
  /**
   * Q-39 (D-25 §2): true when this syllabus version has at least one L1 question for the unit. Derived from the
   * version's questions on load, never stored. At level 0 a unit is quizzed at L1 only (D-26), so without an L1
   * question its Day-1 review could never be built and would become debt that can never be cleared.
   */
  readonly loggable: boolean;
}

export interface Catalog {
  readonly syllabusVersionId: string;
  readonly label: string;
  readonly sourceNote: string;
  readonly chapters: readonly { readonly id: string; readonly title: string; readonly topics: readonly { readonly id: string; readonly title: string }[] }[];
  readonly topicTitles: ReadonlyMap<string, string>;
  readonly units: ReadonlyMap<string, CatalogUnit>;
  readonly questions: ReadonlyMap<string, CatalogQuestion>;
  readonly questionsByUnit: ReadonlyMap<string, readonly CatalogQuestion[]>;
  readonly importance: ImportanceResult;
  readonly bank: readonly TopicBankAvailability[];
  readonly highestLevelByUnit: ReadonlyMap<string, MasteryLevel>;
}

const SOURCE: Record<string, QuestionSource> = { official_pyq: 'official_pyq', trusted_database: 'trusted', practice_material: 'practice' };

/** QS-02: official PYQs are always visibly distinguishable; nothing else is ever called a PYQ. */
function sourceLabel(source: QuestionSource, examEquivalent: boolean, name: string): string {
  if (source === 'official_pyq') return `Official PYQ (${name})`;
  if (source === 'trusted') return examEquivalent ? 'Exam-level practice question (not a PYQ)' : 'Trusted question bank (not a PYQ)';
  return 'Practice question (not a PYQ)';
}

/** D-03 §3.1: which (source, level) pairs give eligible evidence. */
function eligible(q: Pick<CatalogQuestion, 'level' | 'source' | 'examEquivalent'>): boolean {
  if (q.level <= 2) return true;
  return q.source === 'official_pyq' || (q.source === 'trusted' && q.examEquivalent);
}

const cache = new Map<string, Promise<Catalog>>();

export function loadCatalog(db: Kysely<Database>, syllabusVersionId: string): Promise<Catalog> {
  let entry = cache.get(syllabusVersionId);
  if (entry === undefined) {
    entry = readCatalog(db, syllabusVersionId);
    cache.set(syllabusVersionId, entry);
    entry.catch(() => cache.delete(syllabusVersionId));
  }
  return entry;
}

async function readCatalog(db: Kysely<Database>, syllabusVersionId: string): Promise<Catalog> {
  const version = await db.selectFrom('syllabus_version').selectAll().where('id', '=', syllabusVersionId).executeTakeFirstOrThrow();
  const chapters = await db.selectFrom('chapter').selectAll().where('syllabus_version_id', '=', syllabusVersionId).orderBy('ord').execute();
  const topics = await db.selectFrom('topic').selectAll().where('syllabus_version_id', '=', syllabusVersionId).orderBy('ord').execute();
  const units = await db.selectFrom('learning_unit').selectAll().where('syllabus_version_id', '=', syllabusVersionId).orderBy('ord').execute();
  const unitTopics = await db
    .selectFrom('learning_unit_topic')
    .innerJoin('learning_unit', 'learning_unit.id', 'learning_unit_topic.learning_unit_id')
    .select(['learning_unit_topic.learning_unit_id', 'learning_unit_topic.topic_id'])
    .where('learning_unit.syllabus_version_id', '=', syllabusVersionId)
    .orderBy('learning_unit_topic.topic_id')
    .execute();
  const questions = await db
    .selectFrom('question')
    .innerJoin('question_source', 'question_source.id', 'question.source_id')
    .select(['question.id', 'question.stem', 'question.options', 'question.answer_option', 'question.level', 'question.exam_equivalent', 'question.is_official_pyq', 'question.difficulty', 'question.duration_seconds', 'question.points', 'question_source.type as source_type', 'question_source.name as source_name', 'question_source.ai_generated'])
    .where('question.syllabus_version_id', '=', syllabusVersionId)
    .orderBy('question.ord')
    .execute();
  const questionUnits = await db
    .selectFrom('question_learning_unit')
    .innerJoin('question', 'question.id', 'question_learning_unit.question_id')
    .select(['question_learning_unit.question_id', 'question_learning_unit.learning_unit_id'])
    .where('question.syllabus_version_id', '=', syllabusVersionId)
    .orderBy('question_learning_unit.learning_unit_id')
    .execute();

  const topicsOfUnit = new Map<string, string[]>();
  for (const r of unitTopics) topicsOfUnit.set(r.learning_unit_id, [...(topicsOfUnit.get(r.learning_unit_id) ?? []), r.topic_id]);
  const baseUnits = new Map(units.map((u) => [u.id, { id: u.id, title: u.title, description: u.description, topicIds: topicsOfUnit.get(u.id) ?? [] }]));
  const unitsOfQuestion = new Map<string, string[]>();
  for (const r of questionUnits) unitsOfQuestion.set(r.question_id, [...(unitsOfQuestion.get(r.question_id) ?? []), r.learning_unit_id]);

  const questionMap = new Map<string, CatalogQuestion>();
  const byUnit = new Map<string, CatalogQuestion[]>();
  for (const q of questions) {
    if (q.ai_generated) continue; // QS-05: never served in Exam Prep
    const luIds = unitsOfQuestion.get(q.id) ?? [];
    const topicIds = [...new Set(luIds.flatMap((u) => baseUnits.get(u)?.topicIds ?? []))].sort();
    const source = SOURCE[q.source_type] ?? 'practice';
    const cq: CatalogQuestion = {
      id: q.id,
      stem: q.stem,
      options: q.options as string[],
      answer: q.answer_option,
      level: q.level as 1 | 2 | 3 | 4,
      source,
      sourceLabel: sourceLabel(source, q.exam_equivalent, q.source_name),
      examEquivalent: q.exam_equivalent,
      officialPyq: q.is_official_pyq,
      difficulty: q.difficulty,
      durationSeconds: q.duration_seconds,
      points: q.points,
      luIds,
      topicIds,
    };
    questionMap.set(q.id, cq);
    for (const u of luIds) byUnit.set(u, [...(byUnit.get(u) ?? []), cq]);
  }
  // Q-39: loggable is derived from the questions served (AI-generated ones are already excluded, QS-05, Q-44).
  const unitMap = new Map<string, CatalogUnit>(
    [...baseUnits.values()].map((u) => [u.id, { ...u, loggable: (byUnit.get(u.id) ?? []).some((q) => q.level === 1) }]),
  );

  const chapterTopics = chapters.map((c) => ({ id: c.id, title: c.title, topics: topics.filter((t) => t.chapter_id === c.id).map((t) => ({ id: t.id, title: t.title })) }));
  const importance = computeImportance(
    {
      chapters: chapters.map((c) => ({
        id: c.id,
        firstAppearedOn: parseLocalDate(c.first_appeared_on),
        officialFigure: null,
        topics: topics.filter((t) => t.chapter_id === c.id).map((t) => ({ id: t.id, firstAppearedOn: parseLocalDate(t.first_appeared_on), officialFigure: null })),
      })),
      sections: [],
      papers: [],
    },
    PARAMETER_SET_V2,
  );
  const all = [...questionMap.values()];
  const bank: TopicBankAvailability[] = topics.map((t) => {
    const inTopic = all.filter((q) => q.topicIds.includes(t.id));
    return { topicId: t.id, hasOfficialPyqs: inTopic.some((q) => q.officialPyq), hasExamLevelQuestions: inTopic.some((q) => q.level >= 3 && eligible(q)) };
  });
  const highest = new Map<string, MasteryLevel>();
  for (const u of unitMap.keys()) {
    const levels = (byUnit.get(u) ?? []).filter(eligible).map((q) => q.level);
    highest.set(u, (levels.length === 0 ? 0 : Math.max(...levels)) as MasteryLevel);
  }

  return {
    syllabusVersionId,
    label: version.label,
    sourceNote: version.source_note,
    chapters: chapterTopics,
    topicTitles: new Map(topics.map((t) => [t.id, t.title])),
    units: unitMap,
    questions: questionMap,
    questionsByUnit: byUnit,
    importance,
    bank,
    highestLevelByUnit: highest,
  };
}
