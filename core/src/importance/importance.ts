/**
 * D-05 — Chapter importance I_c and topic weights ω_t.
 *
 * Calculation order (D-05 §3.5), identical at both levels:
 *   1. official shares (§3.1), with completeness and zero-sum checks (Q-11);
 *   2. historical PYQ shares over each item's post-introduction papers (Q-17), and
 *      sufficiency in distinct qualifying exam years (Q-18); newness opp_i computed separately (Q-14);
 *   3. new-item neutral substitution and proportional rescale, also with no new items;
 *      no observable history ⇒ PYQ insufficient;
 *   4. combination by basis (§3.4), floor only on a PYQ-only basis;
 *   5. final normalization.
 * Importance depends only on catalog data and parameters, never on student activity.
 * Rules served: RDY-05, RDY-01, JRN-03, SYL-01/02, QS-02.
 */
import { InvalidCatalogError, InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ImportanceParameters, ParameterSet } from '../parameters.ts';
import { toDayNumber, type LocalDate } from '../time/local-date.ts';

/** A published figure; a single value has min = max. Ranges resolve to their midpoint. */
export interface OfficialRange {
  readonly min: number;
  readonly max: number;
}

/**
 * One official figure, in any of the measures the authority published. A level uses one
 * common measure for all its figures: marks if every figure has marks (marks are preferred,
 * §4), otherwise question counts, otherwise percentages of the exam.
 */
export interface OfficialFigure {
  readonly marks: OfficialRange | null;
  readonly questionCount: OfficialRange | null;
  readonly percent: OfficialRange | null;
}

export interface TopicInput {
  readonly id: string;
  /** Effective date E_t of the topic's first-appeared syllabus version (DOMAIN_MODEL SyllabusTopic). */
  readonly firstAppearedOn: LocalDate;
  /** Official topic weightage, if published. */
  readonly officialFigure: OfficialFigure | null;
}

export interface ChapterInput {
  readonly id: string;
  /** Effective date E_c of the chapter's first-appeared syllabus version (DOMAIN_MODEL Chapter). */
  readonly firstAppearedOn: LocalDate;
  /** Chapter-level official weightage, if published. */
  readonly officialFigure: OfficialFigure | null;
  /** Active topics of this chapter (≥ 1, audit Q-15). */
  readonly topics: readonly TopicInput[];
}

/** A section-level official figure covering a set of chapters (§3.1). */
export interface OfficialSection {
  readonly id: string;
  readonly figure: OfficialFigure;
  readonly chapterIds: readonly string[];
}

export interface PyqQuestion {
  readonly marks: number;
  /** Validated mapping to active topics. Empty when the question does not map to the current syllabus. */
  readonly topicIds: readonly string[];
}

export interface PyqPaper {
  readonly id: string;
  /** Exact calendar exam date (DOMAIN_MODEL Question PYQ metadata, Q-14/Q-17). */
  readonly examOn: LocalDate;
  /** The paper's total marks, including questions that do not map to the current syllabus. */
  readonly totalMarks: number;
  readonly questions: readonly PyqQuestion[];
}

/** Active-syllabus catalog data for one exam. Removed chapters and topics are not included. */
export interface ImportanceCatalog {
  readonly chapters: readonly ChapterInput[];
  readonly sections: readonly OfficialSection[];
  readonly papers: readonly PyqPaper[];
}

export type ImportanceBasis = 'official+pyq' | 'official' | 'pyq' | 'uniform';

export type ImportanceReasonCode =
  | 'IMP_BASIS_OFFICIAL_PYQ'
  | 'IMP_BASIS_OFFICIAL_ONLY_PYQ_INSUFFICIENT'
  | 'IMP_BASIS_PYQ_ONLY_FLOOR_APPLIED'
  | 'IMP_BASIS_UNIFORM'
  | 'IMP_SECTION_EQUAL_SPLIT'
  | 'IMP_NEW_CHAPTER_NEUTRAL_PYQ'
  | 'IMP_NEW_TOPIC_NEUTRAL_PYQ'
  | 'IMP_OFFICIAL_INCOMPLETE'
  | 'IMP_PYQ_NO_OBSERVABLE_HISTORY'
  | 'IMP_RANGE_MIDPOINT'
  | 'IMP_YEAR_EXCLUDED_LOW_MAPPING'
  | 'IMP_ZERO_OFFICIAL_FLAGGED';

/** Internal / ops-facing reason (D-05 §9). `subject` names the chapter, topic, section or paper concerned. */
export interface ImportanceReason {
  readonly code: ImportanceReasonCode;
  readonly subject: string | null;
  readonly values: Readonly<Record<string, number>>;
}

/** One weighted item (a chapter or a topic). */
export interface WeightedItem {
  readonly id: string;
  /** I_c or ω_t after final normalization. */
  readonly weight: number;
  /** null when official weightage is unavailable at this level. */
  readonly officialShare: number | null;
  /** The PYQ share after new-item substitution and rescale; null when PYQ is not used. */
  readonly pyqShare: number | null;
  /** opp_i: distinct qualifying years since introduction (§3.3). */
  readonly opportunities: number;
  /** PYQ-unobservable (opp_i < PYQ_MIN_YEARS). */
  readonly isNew: boolean;
}

/** The outcome for one level: the chapters of the exam, or the topics of one chapter. Internal only (RDY-05). */
export interface LevelWeights {
  readonly basis: ImportanceBasis;
  readonly officialAvailable: boolean;
  readonly pyqSufficient: boolean;
  readonly items: readonly WeightedItem[];
}

export interface ChapterImportance extends WeightedItem {
  readonly topics: LevelWeights;
}

export interface ImportanceResult {
  readonly chapterLevel: Omit<LevelWeights, 'items'>;
  readonly chapters: readonly ChapterImportance[];
  /** Y: the qualifying exam years used, most recent first (Q-18). */
  readonly qualifyingYears: readonly number[];
  readonly reasons: readonly ImportanceReason[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

type Measure = 'marks' | 'questionCount' | 'percent';
/** Measure preference per level: marks, then question counts, then percentages; never combined (Q-23). */
const MEASURES: readonly Measure[] = ['marks', 'questionCount', 'percent'];
/** A section residual within this fraction of the section figure is rounding, not unexplained (D-22 tolerance, Q-25). */
const SECTION_RESIDUAL_TOLERANCE = 1e-9;

function reason(code: ImportanceReasonCode, subject: string | null, values: Record<string, number> = {}): ImportanceReason {
  return { code, subject, values };
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

function assertNonNegativeFinite(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new InvalidInputError(`${name} must be a finite number ≥ 0, got ${value}`);
  }
}

function validateFigure(figure: OfficialFigure, owner: string): void {
  let any = false;
  for (const measure of MEASURES) {
    const range = figure[measure];
    if (range === null) continue;
    any = true;
    assertNonNegativeFinite(range.min, `${owner} ${measure}.min`);
    assertNonNegativeFinite(range.max, `${owner} ${measure}.max`);
    if (range.min > range.max) {
      throw new InvalidInputError(`${owner} ${measure} range has min > max`);
    }
  }
  if (!any) {
    throw new InvalidInputError(`${owner} has an official figure with no published value`);
  }
}

interface CatalogIndex {
  readonly chapterOfTopic: ReadonlyMap<string, string>;
}

function validateCatalog(catalog: ImportanceCatalog): CatalogIndex {
  if (catalog.chapters.length === 0) {
    throw new InvalidInputError('The catalog has no active chapters');
  }
  const chapterIds = new Set<string>();
  const chapterOfTopic = new Map<string, string>();
  for (const chapter of catalog.chapters) {
    if (chapterIds.has(chapter.id)) throw new InvalidInputError(`Duplicate chapter id "${chapter.id}"`);
    chapterIds.add(chapter.id);
    toDayNumber(chapter.firstAppearedOn);
    if (chapter.officialFigure !== null) validateFigure(chapter.officialFigure, `chapter "${chapter.id}"`);
    if (chapter.topics.length === 0) {
      throw new InvalidCatalogError(
        'CATALOG_CHAPTER_WITHOUT_TOPICS',
        `Active chapter "${chapter.id}" has no active topic (DOMAIN_MODEL Chapter invariant, audit Q-15)`,
      );
    }
    for (const topic of chapter.topics) {
      if (chapterOfTopic.has(topic.id)) throw new InvalidInputError(`Duplicate topic id "${topic.id}"`);
      chapterOfTopic.set(topic.id, chapter.id);
      toDayNumber(topic.firstAppearedOn);
      if (topic.officialFigure !== null) validateFigure(topic.officialFigure, `topic "${topic.id}"`);
    }
  }
  const sectionIds = new Set<string>();
  for (const section of catalog.sections) {
    if (sectionIds.has(section.id)) throw new InvalidInputError(`Duplicate section id "${section.id}"`);
    sectionIds.add(section.id);
    validateFigure(section.figure, `section "${section.id}"`);
    if (section.chapterIds.length === 0) throw new InvalidInputError(`Section "${section.id}" covers no chapter`);
    if (new Set(section.chapterIds).size !== section.chapterIds.length) {
      throw new InvalidInputError(`Section "${section.id}" lists a chapter twice`);
    }
    for (const id of section.chapterIds) {
      if (!chapterIds.has(id)) throw new InvalidInputError(`Section "${section.id}" references unknown chapter "${id}"`);
    }
  }
  const paperIds = new Set<string>();
  for (const paper of catalog.papers) {
    if (paperIds.has(paper.id)) throw new InvalidInputError(`Duplicate paper id "${paper.id}"`);
    paperIds.add(paper.id);
    toDayNumber(paper.examOn);
    if (!Number.isFinite(paper.totalMarks) || paper.totalMarks <= 0) {
      throw new InvalidInputError(`Paper "${paper.id}" totalMarks must be > 0, got ${paper.totalMarks}`);
    }
    let marks = 0;
    for (const question of paper.questions) {
      assertNonNegativeFinite(question.marks, `paper "${paper.id}" question marks`);
      marks += question.marks;
      if (new Set(question.topicIds).size !== question.topicIds.length) {
        throw new InvalidInputError(`Paper "${paper.id}" has a question mapped to the same topic twice`);
      }
      for (const id of question.topicIds) {
        if (!chapterOfTopic.has(id)) throw new InvalidInputError(`Paper "${paper.id}" maps to unknown topic "${id}"`);
      }
    }
    if (marks > paper.totalMarks) {
      throw new InvalidInputError(`Paper "${paper.id}" question marks exceed its totalMarks`);
    }
  }
  return { chapterOfTopic };
}

// ---------------------------------------------------------------------------------------------
// Step 1: official shares (§3.1, Q-11)
// ---------------------------------------------------------------------------------------------

/** Official share per item id, or null when official weightage is unavailable at this level. */
type OfficialOutcome = { readonly shares: ReadonlyMap<string, number> | null };

/** The common measure for a set of figures, or null when they share none (no common scale). */
function commonMeasure(figures: readonly OfficialFigure[]): Measure | null {
  for (const measure of MEASURES) {
    if (figures.every((f) => f[measure] !== null)) return measure;
  }
  return null;
}

function figureValue(figure: OfficialFigure, measure: Measure, subject: string, reasons: ImportanceReason[]): number {
  const range = figure[measure];
  if (range === null) {
    throw new InvalidInputError(`Figure for "${subject}" lacks the common measure "${measure}"`);
  }
  if (range.min !== range.max) {
    reasons.push(reason('IMP_RANGE_MIDPOINT', subject, { min: range.min, max: range.max }));
  }
  return (range.min + range.max) / 2;
}

/** Chapter-level official shares: chapter-level, section-level or a deterministic mix (§3.1). */
function chapterOfficialShares(catalog: ImportanceCatalog, reasons: ImportanceReason[]): OfficialOutcome {
  const figures = [
    ...catalog.chapters.flatMap((c) => (c.officialFigure === null ? [] : [c.officialFigure])),
    ...catalog.sections.map((s) => s.figure),
  ];
  if (figures.length === 0) return { shares: null }; // none published
  const incomplete = (): OfficialOutcome => {
    reasons.push(reason('IMP_OFFICIAL_INCOMPLETE', null));
    return { shares: null };
  };
  const measure = commonMeasure(figures);
  if (measure === null) return incomplete(); // no single measure covers every figure (Q-23)

  const sectionsOf = new Map<string, OfficialSection[]>();
  for (const section of catalog.sections) {
    for (const id of section.chapterIds) sectionsOf.set(id, [...(sectionsOf.get(id) ?? []), section]);
  }
  // A chapter in several sections is ambiguous, even with its own figure (Q-26).
  if ([...sectionsOf.values()].some((list) => list.length > 1)) return incomplete();

  const pending: ImportanceReason[] = [];
  const own = new Map<string, number>();
  for (const chapter of catalog.chapters) {
    if (chapter.officialFigure !== null) own.set(chapter.id, figureValue(chapter.officialFigure, measure, chapter.id, pending));
  }
  // Total T: chapters in no section contribute their own figure; each section's figure counts exactly once (Q-24).
  let total = 0;
  const value = new Map<string, number>();
  for (const chapter of catalog.chapters) {
    const ownValue = own.get(chapter.id);
    if (!sectionsOf.has(chapter.id)) {
      if (ownValue === undefined) return incomplete(); // a chapter in no section, without its own figure
      total += ownValue;
      value.set(chapter.id, ownValue);
    }
  }
  for (const section of catalog.sections) {
    const sectionValue = figureValue(section.figure, measure, section.id, pending);
    total += sectionValue;
    const remaining = section.chapterIds.filter((id) => !own.has(id));
    let remainder = sectionValue;
    for (const id of section.chapterIds) {
      const ownValue = own.get(id);
      if (ownValue !== undefined) {
        remainder -= ownValue;
        value.set(id, ownValue);
      }
    }
    if (Math.abs(remainder) <= SECTION_RESIDUAL_TOLERANCE * sectionValue) remainder = 0; // rounding only (Q-25)
    if (remainder < 0) return incomplete(); // a negative section remainder
    if (remaining.length === 0) {
      if (remainder > 0) return incomplete(); // unexplained residual; never renormalized (Q-25)
      continue;
    }
    for (const id of remaining) value.set(id, remainder / remaining.length);
    pending.push(reason('IMP_SECTION_EQUAL_SPLIT', section.id, { chapters: remaining.length }));
  }
  if (total <= 0) {
    reasons.push(...pending, reason('IMP_ZERO_OFFICIAL_FLAGGED', null, { total }));
    return { shares: null };
  }
  reasons.push(...pending);
  const shares = new Map<string, number>();
  for (const [id, v] of value) shares.set(id, v / total);
  for (const chapter of catalog.chapters) {
    if (own.get(chapter.id) === 0) reasons.push(reason('IMP_ZERO_OFFICIAL_FLAGGED', chapter.id));
  }
  return { shares };
}

/** Topic-level official shares: available only if every active topic has a figure (§3.5, Q-11). */
function topicOfficialShares(chapter: ChapterInput, reasons: ImportanceReason[]): OfficialOutcome {
  const published = chapter.topics.flatMap((t) => (t.officialFigure === null ? [] : [{ id: t.id, figure: t.officialFigure }]));
  if (published.length === 0) return { shares: null };
  if (published.length < chapter.topics.length) {
    reasons.push(reason('IMP_OFFICIAL_INCOMPLETE', chapter.id)); // never read as zeros for unlisted topics
    return { shares: null };
  }
  const measure = commonMeasure(published.map((p) => p.figure));
  if (measure === null) {
    reasons.push(reason('IMP_OFFICIAL_INCOMPLETE', chapter.id));
    return { shares: null };
  }
  const pending: ImportanceReason[] = [];
  const values = published.map((p) => ({ id: p.id, value: figureValue(p.figure, measure, p.id, pending) }));
  const total = sum(values.map((v) => v.value));
  reasons.push(...pending);
  if (total <= 0) {
    reasons.push(reason('IMP_ZERO_OFFICIAL_FLAGGED', chapter.id, { total }));
    return { shares: null };
  }
  const shares = new Map<string, number>();
  for (const { id, value } of values) {
    shares.set(id, value / total);
    if (value === 0) reasons.push(reason('IMP_ZERO_OFFICIAL_FLAGGED', id));
  }
  return { shares };
}

// ---------------------------------------------------------------------------------------------
// Step 2: PYQ evidence (§3.2, §3.5; Q-12, Q-14, Q-17, Q-18)
// ---------------------------------------------------------------------------------------------

/** Per-paper mapped marks on chapters and topics, after the equal chapter split then equal topic split. */
interface PaperMarks {
  readonly paper: PyqPaper;
  readonly year: number;
  readonly examDay: number;
  readonly mappedMarks: number;
  readonly chapterMarks: ReadonlyMap<string, number>;
  readonly topicMarks: ReadonlyMap<string, number>;
  /** Number of mapped questions touching each chapter. */
  readonly chapterQuestions: ReadonlyMap<string, number>;
}

function add(map: Map<string, number>, key: string, amount: number): void {
  map.set(key, (map.get(key) ?? 0) + amount);
}

function paperMarks(paper: PyqPaper, index: CatalogIndex): PaperMarks {
  let mappedMarks = 0;
  const chapterMarks = new Map<string, number>();
  const topicMarks = new Map<string, number>();
  const chapterQuestions = new Map<string, number>();
  for (const question of paper.questions) {
    if (question.topicIds.length === 0) continue; // unmapped: counts only toward totalMarks
    mappedMarks += question.marks;
    const topicsByChapter = new Map<string, string[]>();
    for (const topicId of question.topicIds) {
      const chapterId = index.chapterOfTopic.get(topicId);
      if (chapterId === undefined) throw new InvalidInputError(`Unknown topic "${topicId}"`);
      topicsByChapter.set(chapterId, [...(topicsByChapter.get(chapterId) ?? []), topicId]);
    }
    const perChapter = question.marks / topicsByChapter.size; // multi-chapter questions split equally (§3.2)
    for (const [chapterId, topicIds] of topicsByChapter) {
      add(chapterMarks, chapterId, perChapter);
      add(chapterQuestions, chapterId, 1);
      for (const topicId of topicIds) add(topicMarks, topicId, perChapter / topicIds.length); // then across topics (§3.5)
    }
  }
  return {
    paper,
    year: Number(paper.examOn.slice(0, 4)),
    examDay: toDayNumber(paper.examOn),
    mappedMarks,
    chapterMarks,
    topicMarks,
    chapterQuestions,
  };
}

/** The qualifying papers of each year in Y (most recent PYQ_YEARS_WINDOW distinct qualifying years). */
interface PyqWindow {
  readonly years: readonly number[];
  readonly papersByYear: ReadonlyMap<number, readonly PaperMarks[]>;
}

function pyqWindow(catalog: ImportanceCatalog, index: CatalogIndex, params: ImportanceParameters, reasons: ImportanceReason[]): PyqWindow {
  const byYear = new Map<number, PaperMarks[]>();
  for (const paper of catalog.papers) {
    const marks = paperMarks(paper, index);
    const mappedFraction = marks.mappedMarks / paper.totalMarks;
    if (mappedFraction < params.mappingMin) {
      reasons.push(reason('IMP_YEAR_EXCLUDED_LOW_MAPPING', paper.id, { mappedFraction }));
      continue; // a non-qualifying paper contributes nothing (§3.2)
    }
    byYear.set(marks.year, [...(byYear.get(marks.year) ?? []), marks]);
  }
  const years = [...byYear.keys()].sort((a, b) => b - a).slice(0, params.pyqYearsWindow);
  const papersByYear = new Map<number, readonly PaperMarks[]>();
  for (const year of years) papersByYear.set(year, byYear.get(year) ?? []);
  return { years, papersByYear };
}

/** P_i,y: qualifying papers of year y dated on or after E_i (a paper on E_i counts). */
function postIntroductionPapers(window: PyqWindow, year: number, introducedDay: number): PaperMarks[] {
  return (window.papersByYear.get(year) ?? []).filter((p) => p.examDay >= introducedDay);
}

/** opp_i = |{ y ∈ Y : P_i,y ≠ ∅ }| — never depends on marks (Q-14). */
function opportunities(window: PyqWindow, introducedOn: LocalDate): number {
  const introducedDay = toDayNumber(introducedOn);
  return window.years.filter((y) => postIntroductionPapers(window, y, introducedDay).length > 0).length;
}

/** pyq_share_c = mean over Y^c of (marks on c / total mapped marks) in P_c,y (§3.2). */
function chapterHistoricalShare(window: PyqWindow, chapter: ChapterInput): number {
  const introducedDay = toDayNumber(chapter.firstAppearedOn);
  const shares: number[] = [];
  for (const year of window.years) {
    const papers = postIntroductionPapers(window, year, introducedDay);
    if (papers.length === 0) continue; // pre-introduction: excluded, never a zero (Q-17)
    const total = sum(papers.map((p) => p.mappedMarks));
    shares.push(sum(papers.map((p) => p.chapterMarks.get(chapter.id) ?? 0)) / total);
  }
  return shares.length === 0 ? 0 : sum(shares) / shares.length;
}

/** pyq_share_t = mean over Y_c^t of (marks on t / marks on c) in P_t,y; 0 if Y_c^t is empty (§3.5). */
function topicHistoricalShare(window: PyqWindow, chapter: ChapterInput, topic: TopicInput): number {
  const introducedDay = toDayNumber(topic.firstAppearedOn);
  const shares: number[] = [];
  for (const year of window.years) {
    const papers = postIntroductionPapers(window, year, introducedDay);
    const chapterMarks = sum(papers.map((p) => p.chapterMarks.get(chapter.id) ?? 0));
    if (chapterMarks <= 0) continue; // no chapter marks (or pre-introduction): excluded, never a zero
    shares.push(sum(papers.map((p) => p.topicMarks.get(topic.id) ?? 0)) / chapterMarks);
  }
  return shares.length === 0 ? 0 : sum(shares) / shares.length;
}

/** Mapped PYQ questions touching the chapter across Y, for topic-level sufficiency (§3.5). */
function chapterQuestionCount(window: PyqWindow, chapter: ChapterInput): number {
  let count = 0;
  for (const year of window.years) {
    for (const p of window.papersByYear.get(year) ?? []) count += p.chapterQuestions.get(chapter.id) ?? 0;
  }
  return count;
}

// ---------------------------------------------------------------------------------------------
// Steps 3–5: substitution, rescale, combination, normalization (§3.3, §3.4) — shared by both levels
// ---------------------------------------------------------------------------------------------

interface LevelItem {
  readonly id: string;
  /** Official share, or null when official weightage is unavailable at this level. */
  readonly official: number | null;
  /** Historical PYQ share over the item's post-introduction papers (step 2). */
  readonly historical: number;
  /** opp_i (§3.3). */
  readonly opportunities: number;
}

interface LevelInput {
  readonly items: readonly LevelItem[];
  readonly officialAvailable: boolean;
  readonly pyqSufficient: boolean;
  readonly newItemCode: 'IMP_NEW_CHAPTER_NEUTRAL_PYQ' | 'IMP_NEW_TOPIC_NEUTRAL_PYQ';
  /** Subject for level-wide reasons (null at chapter level, the chapter id at topic level). */
  readonly subject: string | null;
}

function levelItems(
  ids: readonly { readonly id: string; readonly firstAppearedOn: LocalDate }[],
  official: ReadonlyMap<string, number> | null,
  historical: (id: string) => number,
  window: PyqWindow,
): LevelItem[] {
  return ids.map(({ id, firstAppearedOn }) => {
    let share: number | null = null;
    if (official !== null) {
      const value = official.get(id);
      if (value === undefined) throw new InvalidInputError(`No official share resolved for "${id}"`);
      share = value;
    }
    return { id, official: share, historical: historical(id), opportunities: opportunities(window, firstAppearedOn) };
  });
}

function combineLevel(input: LevelInput, params: ImportanceParameters, reasons: ImportanceReason[]): LevelWeights {
  const n = input.items.length;
  const isNew = (item: LevelItem): boolean => item.opportunities < params.pyqMinYears;
  const neutral = (item: LevelItem): number => (item.official === null ? 1 / n : item.official);

  // Step 3 (§3.3): neutral share for new items; observable items rescaled in proportion to fill
  // the remainder — also when no item is new. No observable history ⇒ PYQ insufficient.
  let pyqSufficient = input.pyqSufficient;
  let pyq: ReadonlyMap<string, number> | null = null;
  if (pyqSufficient) {
    const observable = input.items.filter((item) => !isNew(item));
    const observableTotal = sum(observable.map((item) => item.historical));
    if (observable.length > 0 && observableTotal <= 0) {
      pyqSufficient = false;
      reasons.push(reason('IMP_PYQ_NO_OBSERVABLE_HISTORY', input.subject));
    } else {
      const remainder = Math.max(0, 1 - sum(input.items.filter(isNew).map(neutral)));
      const shares = new Map<string, number>();
      for (const item of input.items) {
        if (isNew(item)) {
          shares.set(item.id, neutral(item));
          reasons.push(reason(input.newItemCode, item.id, { opportunities: item.opportunities }));
        } else {
          shares.set(item.id, (item.historical / observableTotal) * remainder);
        }
      }
      pyq = shares;
    }
  }
  const pyqOf = (item: LevelItem): number | null => (pyq === null ? null : (pyq.get(item.id) ?? null));

  // Step 4 (§3.4): combination by basis; the floor applies only on a PYQ-only basis.
  let basis: ImportanceBasis;
  let raw: (item: LevelItem) => number;
  if (input.officialAvailable && pyq !== null) {
    basis = 'official+pyq';
    raw = (item) => (requireShare(item.official, item.id) + requireShare(pyqOf(item), item.id)) / 2;
    reasons.push(reason('IMP_BASIS_OFFICIAL_PYQ', input.subject));
  } else if (input.officialAvailable) {
    basis = 'official';
    raw = (item) => requireShare(item.official, item.id);
    reasons.push(reason('IMP_BASIS_OFFICIAL_ONLY_PYQ_INSUFFICIENT', input.subject));
  } else if (pyq !== null) {
    basis = 'pyq';
    const floor = params.floorFractionOfUniform / n;
    raw = (item) => Math.max(requireShare(pyqOf(item), item.id), floor);
    const flooredItems = input.items.filter((item) => requireShare(pyqOf(item), item.id) < floor).length;
    reasons.push(reason('IMP_BASIS_PYQ_ONLY_FLOOR_APPLIED', input.subject, { floor, flooredItems }));
  } else {
    basis = 'uniform';
    raw = () => 1 / n;
    reasons.push(reason('IMP_BASIS_UNIFORM', input.subject));
  }

  // Step 5: final normalization. The denominator is > 0 by construction (§3.5); checked, never assumed.
  const rawValues = input.items.map((item) => ({ item, value: raw(item) }));
  const total = sum(rawValues.map((r) => r.value));
  if (!(total > 0)) {
    throw new InvalidInputError(`Importance normalization denominator is not positive (${total})`);
  }
  return {
    basis,
    officialAvailable: input.officialAvailable,
    pyqSufficient,
    items: rawValues.map(({ item, value }) => ({
      id: item.id,
      weight: value / total,
      officialShare: item.official,
      pyqShare: pyqOf(item),
      opportunities: item.opportunities,
      isNew: isNew(item),
    })),
  };
}

function requireShare(share: number | null, id: string): number {
  if (share === null) throw new InvalidInputError(`Missing share for "${id}"`);
  return share;
}

// ---------------------------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------------------------

/** Computes chapter importance I_c and topic weights ω_t for an exam's active catalog (D-05). */
export function computeImportance(catalog: ImportanceCatalog, params: ParameterSet): ImportanceResult {
  const ip = params.importance;
  const index = validateCatalog(catalog);
  const reasons: ImportanceReason[] = [];

  const window = pyqWindow(catalog, index, ip, reasons);
  const chapterOfficial = chapterOfficialShares(catalog, reasons);
  const chapterById = new Map(catalog.chapters.map((c) => [c.id, c]));
  const chapterLevel = combineLevel(
    {
      items: levelItems(catalog.chapters, chapterOfficial.shares, (id) => chapterHistoricalShare(window, requireChapter(chapterById, id)), window),
      officialAvailable: chapterOfficial.shares !== null,
      pyqSufficient: window.years.length >= ip.pyqMinYears,
      newItemCode: 'IMP_NEW_CHAPTER_NEUTRAL_PYQ',
      subject: null,
    },
    ip,
    reasons,
  );

  const chapters = chapterLevel.items.map((item): ChapterImportance => {
    const chapter = requireChapter(chapterById, item.id);
    const topicById = new Map(chapter.topics.map((t) => [t.id, t]));
    const topicOfficial = topicOfficialShares(chapter, reasons);
    const topics = combineLevel(
      {
        items: levelItems(
          chapter.topics,
          topicOfficial.shares,
          (id) => {
            const topic = topicById.get(id);
            if (topic === undefined) throw new InvalidInputError(`Unknown topic "${id}"`);
            return topicHistoricalShare(window, chapter, topic);
          },
          window,
        ),
        officialAvailable: topicOfficial.shares !== null,
        pyqSufficient: chapterQuestionCount(window, chapter) >= ip.topicMinQuestions,
        newItemCode: 'IMP_NEW_TOPIC_NEUTRAL_PYQ',
        subject: chapter.id,
      },
      ip,
      reasons,
    );
    return { ...item, topics };
  });

  return {
    chapterLevel: { basis: chapterLevel.basis, officialAvailable: chapterLevel.officialAvailable, pyqSufficient: chapterLevel.pyqSufficient },
    chapters,
    qualifyingYears: window.years,
    reasons,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

function requireChapter(byId: ReadonlyMap<string, ChapterInput>, id: string): ChapterInput {
  const chapter = byId.get(id);
  if (chapter === undefined) throw new InvalidInputError(`Unknown chapter "${id}"`);
  return chapter;
}
