/**
 * D-04 — Exam readiness.
 *
 *   q_t         = Σ_k w_k · comp_k(t)                 per covered topic (uncovered: q_t = 0)
 *   Readiness_c = Σ_t ω_t · q_t / Σ_t ω_t             per chapter (= Coverage_c × Quality_c)
 *   Readiness   = Σ_c I_c · Readiness_c               overall
 *
 * Readiness is a pure function of evidence, catalog and parameters. It has **no clock input**, so
 * it never changes because time passes (C-01). Snapshots exist only for the triggers `assessment`
 * (touched chapters only), `syllabus_change` and `model_version_change` (D-04 §3.6).
 * Reuses D-01 (D, C_cum), D-03 (M, evidence weights) and D-05 (I_c, ω_t) — no formula is re-derived.
 * Rules served: RDY-01…07, RDY-09, KN-03, LOG-04, EXIT-02, SYL-02, BASE-04.
 */
import { InvalidCatalogError, InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ImportanceResult } from '../importance/importance.ts';
import {
  masteryEvidenceWeight,
  masteryScore,
  validateMasteryState,
  type MasteryLevel,
  type MasteryState,
  type QuestionLevel,
  type QuestionSource,
} from '../mastery/mastery.ts';
import type { ParameterSet, ReadinessComponentWeights, ReadinessParameters } from '../parameters.ts';
import { validateRetentionState, type RetentionState } from '../retention/retention.ts';

/** Component values for a topic or chapter: R, M, P, X, A, each in [0, 1]. */
export type ReadinessComponents = { readonly [K in keyof ReadinessComponentWeights]: number };

/** Structural bank availability for a topic (a bank property, not a student property; D-04 §3.3). */
export interface TopicBankAvailability {
  readonly topicId: string;
  readonly hasOfficialPyqs: boolean;
  readonly hasExamLevelQuestions: boolean;
}

/** One answered assessment response, in chronological order (D-04 §1). */
export interface AssessedResponse {
  /** Active topics the question maps to. Topics no longer in the syllabus are ignored (SYL-02). */
  readonly topicIds: readonly string[];
  readonly correct: boolean;
  readonly level: QuestionLevel;
  readonly source: QuestionSource;
  readonly examEquivalent: boolean;
  readonly firstTime: boolean;
  readonly baseline: boolean;
}

/** Derived state of one LU (D-01, D-03), with its mapped topics and bank availability ℓ_avail. */
export interface ReadinessLu {
  readonly id: string;
  readonly topicIds: readonly string[];
  readonly retention: RetentionState;
  readonly mastery: MasteryState;
  /** ℓ_avail for M = level / max(1, ℓ_avail) (D-03 §3.6). */
  readonly highestAvailableLevel: MasteryLevel;
}

export type ReadinessTrigger =
  | {
      readonly kind: 'assessment';
      /** Topics of the attempt's answered questions. */
      readonly answeredTopicIds: readonly string[];
      /** LUs whose D-01/D-03 state this attempt changed. */
      readonly changedLuIds: readonly string[];
    }
  | { readonly kind: 'syllabus_change' }
  | { readonly kind: 'model_version_change' };

export type ReadinessTriggerKind = ReadinessTrigger['kind'];

export interface ReadinessInput {
  /** I_c and ω_t for the active syllabus (D-05). */
  readonly importance: ImportanceResult;
  readonly bank: readonly TopicBankAvailability[];
  readonly lus: readonly ReadinessLu[];
  readonly responses: readonly AssessedResponse[];
  readonly trigger: ReadinessTrigger;
  /** The latest snapshot, or null before the first one. */
  readonly previous: ReadinessSnapshot | null;
}

export type ReadinessReasonCode =
  | 'RDY_UPDATED_FROM_QUIZ'
  | 'RDY_CHAPTER_UP'
  | 'RDY_CHAPTER_DOWN'
  | 'RDY_COVERAGE_GAINED'
  | 'RDY_MAIN_WEAKNESS'
  | 'RDY_NEW_LU_ASSESSED'
  | 'RDY_PYQ_UNAVAILABLE'
  | 'RDY_EXAM_LEVEL_UNAVAILABLE'
  | 'RDY_SYLLABUS_CHANGE'
  | 'RDY_NOT_YET_ASSESSED'
  | 'RDY_MODEL_VERSION_RECOMPUTE'
  | 'RDY_IMPORTANCE_UPDATED'
  | 'RDY_BANK_AVAILABILITY_CHANGED';

/** `subject` names the chapter, topic or LU concerned (null for snapshot-wide reasons). */
export interface ReadinessReason {
  readonly code: ReadinessReasonCode;
  readonly subject: string | null;
  readonly values: Readonly<Record<string, number>>;
}

export interface TopicReadiness {
  readonly topicId: string;
  /** ω_t used. */
  readonly weight: number;
  /** ≥ 1 answered assessment response mapped to the topic, including baseline (C-04). */
  readonly covered: boolean;
  /** q_t; 0 when uncovered. */
  readonly quality: number;
  /** null when uncovered. */
  readonly components: ReadinessComponents | null;
  /** Weights after structural redistribution (Σ = 1). */
  readonly componentWeights: ReadinessComponents;
  readonly hasOfficialPyqs: boolean;
  readonly hasExamLevelQuestions: boolean;
  /** Evidence references: LUs contributing to R_t / M_t. */
  readonly evidenceLuIds: readonly string[];
}

export interface ChapterReadiness {
  readonly chapterId: string;
  readonly readiness: number;
  readonly coverage: number;
  /** ω-weighted mean over covered topics; null when the chapter is not yet assessed. */
  readonly components: ReadinessComponents | null;
  readonly mainWeaknessTopicId: string | null;
  /** Coverage > 0. A chapter with coverage 0 is shown as "not yet assessed" and counts as 0. */
  readonly assessed: boolean;
  readonly topics: readonly TopicReadiness[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

/** An immutable ReadinessSnapshot (RDY-07). */
export interface ReadinessSnapshot {
  readonly trigger: ReadinessTriggerKind;
  readonly touchedChapterIds: readonly string[];
  /** Overall readiness; null = "not yet assessed" (no chapter covered). */
  readonly overall: number | null;
  /** Chapter importance I_c used for the overall aggregate. */
  readonly importanceUsed: readonly { readonly chapterId: string; readonly importance: number }[];
  readonly chapters: readonly ChapterReadiness[];
  readonly reasons: readonly ReadinessReason[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

const SUM_TOLERANCE = 1e-9; // D-22: sums compared within 1e-9

function reason(code: ReadinessReasonCode, subject: string | null, values: Record<string, number> = {}): ReadinessReason {
  return { code, subject, values };
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

// ---------------------------------------------------------------------------------------------
// Topic level (§3.1–§3.3)
// ---------------------------------------------------------------------------------------------

/** Σ w·c / max(Σ w, N_FULL) = weighted accuracy × φ(Σ w) (§3.1). A wrong answer never raises it. */
export function evidenceCredit(entries: readonly { readonly weight: number; readonly correct: boolean }[], fullEvidence: number): number {
  const total = sum(entries.map((e) => e.weight));
  const correct = sum(entries.filter((e) => e.correct).map((e) => e.weight));
  return correct / Math.max(total, fullEvidence);
}

/**
 * Component weights after structural redistribution (§3.3):
 * no L3/L4 questions → w_P + w_X redistributed to R, M, A in proportion; otherwise no official
 * PYQs → w_P moves to w_X. Missing content redistributes; missing evidence does not.
 */
export function readinessComponentWeights(
  bank: { readonly hasOfficialPyqs: boolean; readonly hasExamLevelQuestions: boolean },
  params: ReadinessParameters,
): ReadinessComponents {
  const w = params.componentWeights;
  if (bank.hasOfficialPyqs && !bank.hasExamLevelQuestions) {
    throw new InvalidInputError('A topic with official PYQs has exam-level questions (official PYQs are L3/L4, D-03 §4)');
  }
  if (!bank.hasExamLevelQuestions) {
    const factor = (w.retention + w.mastery + w.pyq + w.examLevel + w.accuracy) / (w.retention + w.mastery + w.accuracy);
    return { retention: w.retention * factor, mastery: w.mastery * factor, pyq: 0, examLevel: 0, accuracy: w.accuracy * factor };
  }
  if (!bank.hasOfficialPyqs) {
    return { retention: w.retention, mastery: w.mastery, pyq: 0, examLevel: w.examLevel + w.pyq, accuracy: w.accuracy };
  }
  return { ...w };
}

/** q_t = Σ_k w_k · comp_k(t) (§3.3). */
export function topicQuality(components: ReadinessComponents, weights: ReadinessComponents): number {
  return (
    weights.retention * components.retention +
    weights.mastery * components.mastery +
    weights.pyq * components.pyq +
    weights.examLevel * components.examLevel +
    weights.accuracy * components.accuracy
  );
}

/** An LU has assessment evidence once any evidence has been applied to it (D-01 or D-03). */
function hasEvidence(lu: ReadinessLu): boolean {
  return lu.retention.cumulativeWeight > 0 || lu.mastery.lastEventOn !== null;
}

/**
 * R, M, P, X, A for a covered topic (§3.2). Missing evidence scores 0 (conservative).
 * `responses` are the topic's responses in chronological order; `lus` the LUs mapped to it.
 */
export function topicComponents(
  responses: readonly AssessedResponse[],
  lus: readonly ReadinessLu[],
  params: ParameterSet,
): { readonly components: ReadinessComponents; readonly evidenceLuIds: readonly string[] } {
  const rp = params.readiness;
  const mp = params.mastery;
  const n = rp.fullEvidence;
  const baselineWeight = (r: AssessedResponse): number => (r.baseline ? mp.baselineEvidenceWeight : 1);

  // R_t: simple mean over LUs with retention evidence of D × min(1, C_cum / N_FULL); else baseline-only.
  const withRetention = lus.flatMap((lu) => (lu.retention.demonstratedRetention === null ? [] : [{ lu, d: lu.retention.demonstratedRetention }]));
  const retention =
    withRetention.length > 0
      ? sum(withRetention.map(({ lu, d }) => d * Math.min(1, lu.retention.cumulativeCorrectWeight / n))) / withRetention.length
      : evidenceCredit(responses.filter((r) => r.baseline).map((r) => ({ weight: mp.baselineEvidenceWeight, correct: r.correct })), n);

  // M_t: mean D-03 M over LUs with evidence (unassessed LUs excluded, so logging never moves readiness).
  const assessed = lus.filter(hasEvidence);
  const mastery =
    assessed.length > 0 ? sum(assessed.map((lu) => masteryScore(lu.mastery.level, lu.highestAvailableLevel).score)) / assessed.length : 0;

  // A_t: last 10 responses, all levels and sources (baseline 0.5).
  const accuracy = evidenceCredit(responses.slice(-rp.accuracyWindow).map((r) => ({ weight: baselineWeight(r), correct: r.correct })), n);

  // P_t: last 6 first-time official-PYQ responses only (invariant 7).
  const pyqResponses = responses.filter((r) => r.firstTime && r.source === 'official_pyq').slice(-rp.pyqWindow);
  const pyq = evidenceCredit(pyqResponses.map((r) => ({ weight: baselineWeight(r), correct: r.correct })), n);

  // X_t: last 6 first-time L3/L4 responses with D-03 evidence weights (PYQ 1.0, exam-equivalent 0.8).
  const examEntries = responses.flatMap((r) => {
    if (r.level < 3) return [];
    const weight = masteryEvidenceWeight(
      { level: r.level, correct: r.correct, source: r.source, examEquivalent: r.examEquivalent, mappedLuCount: 1, firstTime: r.firstTime },
      r.baseline,
      mp,
    );
    return weight === null ? [] : [{ weight, correct: r.correct }];
  });
  const examLevel = evidenceCredit(examEntries.slice(-rp.examLevelWindow), n);

  return {
    components: { retention, mastery, pyq, examLevel, accuracy },
    evidenceLuIds: assessed.map((lu) => lu.id),
  };
}

// ---------------------------------------------------------------------------------------------
// Chapter level (§3.4)
// ---------------------------------------------------------------------------------------------

export interface ChapterAggregateInput {
  readonly topicId: string;
  readonly weight: number;
  readonly covered: boolean;
  readonly quality: number;
  readonly components: ReadinessComponents | null;
}

/**
 * Readiness_c = Σ ω·q / Σ ω; Coverage_c = Σ_covered ω / Σ ω; Component_c = ω-weighted mean over
 * covered topics; main weakness = argmax over covered t of ω·(1 − q), ties → lower q, then syllabus order.
 */
export function aggregateChapterReadiness(topics: readonly ChapterAggregateInput[]): {
  readonly readiness: number;
  readonly coverage: number;
  readonly components: ReadinessComponents | null;
  readonly mainWeaknessTopicId: string | null;
} {
  const totalWeight = sum(topics.map((t) => t.weight));
  if (!(totalWeight > 0)) {
    throw new InvalidInputError('Σ ω_t must be > 0 for a chapter (D-04 §5)');
  }
  const covered = topics.flatMap((t) => (t.covered && t.components !== null ? [{ ...t, components: t.components }] : []));
  const coveredWeight = sum(covered.map((t) => t.weight));
  const readiness = sum(topics.map((t) => t.weight * (t.covered ? t.quality : 0))) / totalWeight;
  const coverage = coveredWeight / totalWeight;
  const mean = (key: keyof ReadinessComponents): number => sum(covered.map((t) => t.weight * t.components[key])) / coveredWeight;
  const components: ReadinessComponents | null =
    coveredWeight > 0
      ? { retention: mean('retention'), mastery: mean('mastery'), pyq: mean('pyq'), examLevel: mean('examLevel'), accuracy: mean('accuracy') }
      : null;

  let weakest: { readonly topicId: string; readonly score: number; readonly quality: number } | null = null;
  for (const t of covered) {
    const score = t.weight * (1 - t.quality);
    if (weakest === null || score > weakest.score || (score === weakest.score && t.quality < weakest.quality)) {
      weakest = { topicId: t.topicId, score, quality: t.quality }; // equal score and q: earlier (syllabus order) wins
    }
  }
  return { readiness, coverage, components, mainWeaknessTopicId: weakest === null ? null : weakest.topicId };
}

/**
 * Overall readiness = Σ_c I_c · Readiness_c over active chapters (§3.5). Unassessed chapters count
 * as 0; when no chapter is assessed the result is null ("not yet assessed"), not 0%.
 */
export function aggregateOverallReadiness(
  chapters: readonly { readonly importance: number; readonly readiness: number; readonly assessed: boolean }[],
): number | null {
  return chapters.some((c) => c.assessed) ? sum(chapters.map((c) => c.importance * c.readiness)) : null;
}

// ---------------------------------------------------------------------------------------------
// Validation (catalog first: no value is computed from an invalid catalog, §5, invariant 10)
// ---------------------------------------------------------------------------------------------

interface Indexed {
  readonly chapterOfTopic: ReadonlyMap<string, string>;
  readonly bankByTopic: ReadonlyMap<string, TopicBankAvailability>;
  readonly luById: ReadonlyMap<string, ReadinessLu>;
}

function validateInput(input: ReadinessInput, params: ParameterSet): Indexed {
  const chapters = input.importance.chapters;
  // Defensive catalog guard first (audit Q-15/Q-19).
  for (const chapter of chapters) {
    if (chapter.topics.items.length === 0) {
      throw new InvalidCatalogError(
        'CATALOG_CHAPTER_WITHOUT_TOPICS',
        `Active chapter "${chapter.id}" has no active topic; no readiness snapshot is produced (D-04 §5)`,
      );
    }
  }
  if (chapters.length === 0) throw new InvalidInputError('The catalog has no active chapters');

  const chapterOfTopic = new Map<string, string>();
  const chapterIds = new Set<string>();
  for (const chapter of chapters) {
    if (chapterIds.has(chapter.id)) throw new InvalidInputError(`Duplicate chapter id "${chapter.id}"`);
    chapterIds.add(chapter.id);
    if (!Number.isFinite(chapter.weight) || chapter.weight < 0) throw new InvalidInputError(`I_c of "${chapter.id}" must be ≥ 0`);
    for (const topic of chapter.topics.items) {
      if (chapterOfTopic.has(topic.id)) throw new InvalidInputError(`Duplicate topic id "${topic.id}"`);
      if (!Number.isFinite(topic.weight) || topic.weight < 0) throw new InvalidInputError(`ω of "${topic.id}" must be ≥ 0`);
      chapterOfTopic.set(topic.id, chapter.id);
    }
    if (Math.abs(sum(chapter.topics.items.map((t) => t.weight)) - 1) > SUM_TOLERANCE) {
      throw new InvalidInputError(`Topic weights of "${chapter.id}" must sum to 1 (D-05)`);
    }
  }
  if (Math.abs(sum(chapters.map((c) => c.weight)) - 1) > SUM_TOLERANCE) {
    throw new InvalidInputError('Chapter importance must sum to 1 (D-05)');
  }

  const bankByTopic = new Map<string, TopicBankAvailability>();
  for (const b of input.bank) {
    if (!chapterOfTopic.has(b.topicId)) throw new InvalidInputError(`Bank availability for unknown topic "${b.topicId}"`);
    if (bankByTopic.has(b.topicId)) throw new InvalidInputError(`Duplicate bank availability for "${b.topicId}"`);
    readinessComponentWeights(b, params.readiness); // consistency check
    bankByTopic.set(b.topicId, b);
  }
  for (const topicId of chapterOfTopic.keys()) {
    if (!bankByTopic.has(topicId)) throw new InvalidInputError(`Missing bank availability for topic "${topicId}"`);
  }

  const luById = new Map<string, ReadinessLu>();
  for (const lu of input.lus) {
    if (luById.has(lu.id)) throw new InvalidInputError(`Duplicate LU id "${lu.id}"`);
    validateRetentionState(lu.retention, params.retention);
    validateMasteryState(lu.mastery, params.mastery);
    if (![0, 1, 2, 3, 4].includes(lu.highestAvailableLevel)) throw new InvalidInputError(`ℓ_avail of "${lu.id}" must be 0..4`);
    luById.set(lu.id, lu);
  }
  for (const r of input.responses) {
    if (r.topicIds.length === 0) throw new InvalidInputError('A response must map to at least one topic');
    masteryEvidenceWeight({ ...r, mappedLuCount: 1 }, r.baseline, params.mastery); // validates level/source/exam-equivalent
  }
  if (input.trigger.kind === 'assessment') {
    for (const id of input.trigger.changedLuIds) {
      if (!luById.has(id)) throw new InvalidInputError(`Changed LU "${id}" is not among the LUs`);
    }
    const previous = input.previous;
    if (previous !== null) {
      // An assessment cannot change the syllabus structure; that requires syllabus_change.
      const same =
        previous.chapters.length === chapters.length &&
        previous.chapters.every((pc, i) => {
          const cc = chapters[i];
          return cc !== undefined && pc.chapterId === cc.id && pc.topics.map((t) => t.topicId).join('\u0000') === cc.topics.items.map((t) => t.id).join('\u0000');
        });
      if (!same) throw new InvalidInputError('The syllabus structure differs from the previous snapshot; use a syllabus_change trigger');
    }
  }
  return { chapterOfTopic, bankByTopic, luById };
}

// ---------------------------------------------------------------------------------------------
// Snapshot (§3.5, §3.6)
// ---------------------------------------------------------------------------------------------

/** Computes a new immutable ReadinessSnapshot for a documented trigger (D-04 §3.6). */
export function computeReadinessSnapshot(input: ReadinessInput, params: ParameterSet): ReadinessSnapshot {
  const index = validateInput(input, params);
  const { trigger, previous } = input;
  const chapters = input.importance.chapters;

  const responsesByTopic = new Map<string, AssessedResponse[]>();
  for (const r of input.responses) {
    for (const topicId of new Set(r.topicIds)) {
      if (!index.chapterOfTopic.has(topicId)) continue; // removed topics are excluded (SYL-02)
      responsesByTopic.set(topicId, [...(responsesByTopic.get(topicId) ?? []), r]);
    }
  }
  const lusByTopic = new Map<string, ReadinessLu[]>();
  for (const lu of input.lus) {
    for (const topicId of new Set(lu.topicIds)) {
      if (!index.chapterOfTopic.has(topicId)) continue;
      lusByTopic.set(topicId, [...(lusByTopic.get(topicId) ?? []), lu]);
    }
  }

  // Touched chapters (§3.6): topics of answered questions, or topics mapped to an LU this attempt changed.
  let touched: Set<string>;
  if (trigger.kind === 'assessment') {
    touched = new Set<string>();
    const touch = (topicId: string): void => {
      const chapterId = index.chapterOfTopic.get(topicId);
      if (chapterId !== undefined) touched.add(chapterId);
    };
    trigger.answeredTopicIds.forEach(touch);
    for (const id of trigger.changedLuIds) index.luById.get(id)?.topicIds.forEach(touch);
  } else {
    touched = new Set(chapters.map((c) => c.id));
  }

  const computeChapter = (chapter: ImportanceResult['chapters'][number]): ChapterReadiness => {
    const topics: TopicReadiness[] = chapter.topics.items.map((item) => {
      const bank = index.bankByTopic.get(item.id);
      if (bank === undefined) throw new InvalidInputError(`Missing bank availability for topic "${item.id}"`);
      const componentWeights = readinessComponentWeights(bank, params.readiness);
      const responses = responsesByTopic.get(item.id) ?? [];
      const covered = responses.length > 0;
      const { components, evidenceLuIds } = topicComponents(responses, lusByTopic.get(item.id) ?? [], params);
      return {
        topicId: item.id,
        weight: item.weight,
        covered,
        quality: covered ? topicQuality(components, componentWeights) : 0,
        components: covered ? components : null,
        componentWeights,
        hasOfficialPyqs: bank.hasOfficialPyqs,
        hasExamLevelQuestions: bank.hasExamLevelQuestions,
        evidenceLuIds,
      };
    });
    const aggregate = aggregateChapterReadiness(topics);
    return {
      chapterId: chapter.id,
      readiness: aggregate.readiness,
      coverage: aggregate.coverage,
      components: aggregate.components,
      mainWeaknessTopicId: aggregate.mainWeaknessTopicId,
      assessed: aggregate.coverage > 0,
      topics,
      parameterSetVersion: params.version,
      engineVersion: ENGINE_VERSION,
    };
  };

  const previousById = new Map((previous?.chapters ?? []).map((c) => [c.chapterId, c]));
  const paired = chapters.map((chapter) => {
    if (touched.has(chapter.id)) return { importance: chapter.weight, entry: computeChapter(chapter) };
    const kept = previousById.get(chapter.id);
    if (kept !== undefined) return { importance: chapter.weight, entry: kept }; // untouched: bit-identical (invariant 3)
    const fresh = computeChapter(chapter);
    if (fresh.topics.some((t) => t.covered)) {
      throw new InvalidInputError(`Chapter "${chapter.id}" has evidence but no previous snapshot and was not touched`);
    }
    return { importance: chapter.weight, entry: fresh }; // never displayed before: "not yet assessed"
  });
  const entries = paired.map((p) => p.entry);

  // Overall uses the current I_c, also for untouched chapters (decision D).
  const overall = aggregateOverallReadiness(paired.map((p) => ({ importance: p.importance, readiness: p.entry.readiness, assessed: p.entry.assessed })));

  const reasons = snapshotReasons(input, entries, touched, overall, params);
  return {
    trigger: trigger.kind,
    touchedChapterIds: chapters.filter((c) => touched.has(c.id)).map((c) => c.id),
    overall,
    importanceUsed: chapters.map((c) => ({ chapterId: c.id, importance: c.weight })),
    chapters: entries,
    reasons,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

function snapshotReasons(
  input: ReadinessInput,
  entries: readonly ChapterReadiness[],
  touched: ReadonlySet<string>,
  overall: number | null,
  params: ParameterSet,
): ReadinessReason[] {
  const { trigger, previous } = input;
  const reasons: ReadinessReason[] = [];
  if (trigger.kind === 'assessment') reasons.push(reason('RDY_UPDATED_FROM_QUIZ', null, { chapters: touched.size }));
  if (trigger.kind === 'syllabus_change') reasons.push(reason('RDY_SYLLABUS_CHANGE', null));
  if (trigger.kind === 'model_version_change') {
    // Subject names both versions, parameterSet@engine, before → after (TECHNICAL_ARCHITECTURE §3.3).
    const from = previous === null ? null : `${previous.parameterSetVersion}@${previous.engineVersion}`;
    reasons.push(reason('RDY_MODEL_VERSION_RECOMPUTE', from === null ? null : `${from}→${params.version}@${ENGINE_VERSION}`));
  }
  if (overall === null) reasons.push(reason('RDY_NOT_YET_ASSESSED', null));

  const previousById = new Map((previous?.chapters ?? []).map((c) => [c.chapterId, c]));
  const previousImportance = new Map((previous?.importanceUsed ?? []).map((x) => [x.chapterId, x.importance]));
  for (const entry of entries) {
    if (!entry.assessed) reasons.push(reason('RDY_NOT_YET_ASSESSED', entry.chapterId));
    // Decision D: a changed importance input reaches an assessment snapshot with a reason.
    const oldImportance = previousImportance.get(entry.chapterId);
    const importance = input.importance.chapters.find((c) => c.id === entry.chapterId)?.weight;
    if (trigger.kind === 'assessment' && oldImportance !== undefined && importance !== undefined && oldImportance !== importance) {
      reasons.push(reason('RDY_IMPORTANCE_UPDATED', entry.chapterId, { from: oldImportance, to: importance }));
    }
    if (!touched.has(entry.chapterId)) continue;

    const old = previousById.get(entry.chapterId);
    if (old !== undefined && old.readiness !== entry.readiness) {
      reasons.push(reason(entry.readiness > old.readiness ? 'RDY_CHAPTER_UP' : 'RDY_CHAPTER_DOWN', entry.chapterId, { from: old.readiness, to: entry.readiness }));
    }
    if (entry.mainWeaknessTopicId !== null) reasons.push(reason('RDY_MAIN_WEAKNESS', entry.mainWeaknessTopicId));
    const oldTopics = new Map((old?.topics ?? []).map((t) => [t.topicId, t]));
    let topicWeightsChanged = false;
    for (const topic of entry.topics) {
      if (!topic.hasExamLevelQuestions) reasons.push(reason('RDY_EXAM_LEVEL_UNAVAILABLE', topic.topicId));
      else if (!topic.hasOfficialPyqs) reasons.push(reason('RDY_PYQ_UNAVAILABLE', topic.topicId));
      const before = oldTopics.get(topic.topicId);
      if (before === undefined) continue;
      if (before.weight !== topic.weight) topicWeightsChanged = true;
      if (!before.covered && topic.covered) reasons.push(reason('RDY_COVERAGE_GAINED', topic.topicId, { from: old?.coverage ?? 0, to: entry.coverage }));
      if (trigger.kind === 'assessment' && (before.hasOfficialPyqs !== topic.hasOfficialPyqs || before.hasExamLevelQuestions !== topic.hasExamLevelQuestions)) {
        reasons.push(reason('RDY_BANK_AVAILABILITY_CHANGED', topic.topicId));
      }
      // Invariant 4 explanation requirement (Q-27): an LU's first evidence entering R/M with partial credit and lowering an average.
      const lowered =
        before.components !== null &&
        topic.components !== null &&
        (topic.components.retention < before.components.retention || topic.components.mastery < before.components.mastery);
      if (lowered) {
        for (const luId of topic.evidenceLuIds) {
          if (!before.evidenceLuIds.includes(luId)) reasons.push(reason('RDY_NEW_LU_ASSESSED', luId, {}));
        }
      }
    }
    if (trigger.kind === 'assessment' && topicWeightsChanged && !reasons.some((r) => r.code === 'RDY_IMPORTANCE_UPDATED' && r.subject === entry.chapterId)) {
      reasons.push(reason('RDY_IMPORTANCE_UPDATED', entry.chapterId));
    }
  }
  return reasons;
}
