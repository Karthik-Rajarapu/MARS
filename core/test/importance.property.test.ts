/** D-05 §12 invariants as property tests over random catalogs (fixed seed, D-22). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { PARAMETER_SET_V2 as P } from '../src/parameters.ts';
import {
  computeImportance,
  type ChapterInput,
  type ImportanceCatalog,
  type ImportanceResult,
  type LevelWeights,
  type OfficialFigure,
  type OfficialSection,
  type PyqPaper,
  type WeightedItem,
} from '../src/importance/importance.ts';
import { parseLocalDate, toDayNumber, type LocalDate } from '../src/time/local-date.ts';
import { PROPERTY_SEED } from './support.ts';

const IP = P.importance;
const RUNS = { seed: PROPERTY_SEED, numRuns: 300 };
const TOL = 1e-9;

const dateArb: fc.Arbitrary<LocalDate> = fc
  .record({ year: fc.integer({ min: 2014, max: 2026 }), month: fc.integer({ min: 1, max: 12 }), day: fc.integer({ min: 1, max: 28 }) })
  .map(({ year, month, day }) => parseLocalDate(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`));

const introducedArb: fc.Arbitrary<LocalDate> = fc.oneof({ weight: 3, arbitrary: fc.constant(parseLocalDate('2000-01-01')) }, { weight: 2, arbitrary: dateArb });

const figureArb: fc.Arbitrary<OfficialFigure> = fc
  .record({
    min: fc.integer({ min: 0, max: 40 }),
    spread: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 6 }) }),
    measure: fc.oneof({ weight: 6, arbitrary: fc.constant('marks' as const) }, { weight: 1, arbitrary: fc.constantFrom('questionCount' as const, 'percent' as const) }),
  })
  .map(({ min, spread, measure }) => {
    const range = { min, max: min + spread };
    return { marks: measure === 'marks' ? range : null, questionCount: measure === 'questionCount' ? range : null, percent: measure === 'percent' ? range : null };
  });

interface Shape {
  readonly topicCounts: number[];
  readonly chapterIntro: LocalDate[];
  readonly topicIntro: LocalDate[];
  readonly chapterFigures: (OfficialFigure | null)[];
  readonly topicFigures: (OfficialFigure | null)[];
  readonly sectionOf: number[]; // -1 = no section; else a section index 0..2
  readonly sectionFigures: OfficialFigure[];
  readonly papers: Array<{ date: LocalDate; extraUnmapped: number; questions: Array<{ marks: number; topics: number[] }> }>;
  /** Zero every mark on chapter 0 and add zero-mark chapter-0 questions: its topics stay PYQ-sufficient with no history. */
  readonly zeroHistoryChapter: boolean;
}

const shapeArb: fc.Arbitrary<Shape> = fc
  .array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 5 })
  .chain((topicCounts) => {
    const nChapters = topicCounts.length;
    const nTopics = topicCounts.reduce((a, b) => a + b, 0);
    return fc.record({
      topicCounts: fc.constant(topicCounts),
      chapterIntro: fc.array(introducedArb, { minLength: nChapters, maxLength: nChapters }),
      topicIntro: fc.array(introducedArb, { minLength: nTopics, maxLength: nTopics }),
      chapterFigures: fc.array(fc.option(figureArb, { nil: null, freq: 2 }), { minLength: nChapters, maxLength: nChapters }),
      topicFigures: fc.array(fc.option(figureArb, { nil: null, freq: 1 }), { minLength: nTopics, maxLength: nTopics }),
      sectionOf: fc.array(fc.oneof({ weight: 3, arbitrary: fc.constant(-1) }, { weight: 1, arbitrary: fc.integer({ min: 0, max: 2 }) }), { minLength: nChapters, maxLength: nChapters }),
      sectionFigures: fc.array(figureArb, { minLength: 3, maxLength: 3 }),
      papers: fc.array(
        fc.record({
          date: dateArb,
          extraUnmapped: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 30 }) }),
          questions: fc.array(
            fc.record({ marks: fc.integer({ min: 0, max: 10 }), topics: fc.uniqueArray(fc.integer({ min: 0, max: nTopics - 1 }), { maxLength: 3 }) }),
            { minLength: 1, maxLength: 8 },
          ),
        }),
        { maxLength: 14 },
      ),
      zeroHistoryChapter: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
    });
  });

function buildCatalog(s: Shape, scale = 1): ImportanceCatalog {
  let next = 0;
  const topicIds: string[] = [];
  const chapters: ChapterInput[] = s.topicCounts.map((count, c) => ({
    id: `c${c}`,
    firstAppearedOn: s.chapterIntro[c] ?? parseLocalDate('2000-01-01'),
    officialFigure: s.chapterFigures[c] ?? null,
    topics: Array.from({ length: count }, () => {
      const i = next++;
      const id = `t${i}`;
      topicIds.push(id);
      return { id, firstAppearedOn: s.topicIntro[i] ?? parseLocalDate('2000-01-01'), officialFigure: s.topicFigures[i] ?? null };
    }),
  }));
  const sections: OfficialSection[] = [0, 1, 2].flatMap((k) => {
    const members = chapters.filter((_, c) => s.sectionOf[c] === k).map((ch) => ch.id);
    const figure = s.sectionFigures[k];
    return members.length === 0 || figure === undefined ? [] : [{ id: `S${k}`, figure, chapterIds: members }];
  });
  const chapterZeroTopics = new Set(chapters[0]?.topics.map((t) => t.id) ?? []);
  const papers: PyqPaper[] = s.papers.map((p, i) => {
    let questions = p.questions.map((q) => ({ marks: q.marks * scale, topicIds: q.topics.map((t) => topicIds[t] ?? 't0') }));
    if (s.zeroHistoryChapter) {
      questions = questions.map((q) => (q.topicIds.some((t) => chapterZeroTopics.has(t)) ? { ...q, marks: 0 } : q));
      questions.push(...Array.from({ length: 12 }, () => ({ marks: 0, topicIds: ['t0'] })));
    }
    const mapped = questions.reduce((a, q) => a + q.marks, 0);
    const totalMarks = mapped + p.extraUnmapped * scale + (mapped === 0 && p.extraUnmapped === 0 ? scale : 0);
    return { id: `p${i}`, examOn: p.date, totalMarks, questions };
  });
  return { chapters, sections, papers };
}

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function levels(r: ImportanceResult): Array<{ level: Omit<LevelWeights, 'items'>; items: readonly WeightedItem[] }> {
  return [{ level: r.chapterLevel, items: r.chapters }, ...r.chapters.map((c) => ({ level: c.topics, items: c.topics.items }))];
}

function forEachCatalog(check: (catalog: ImportanceCatalog, result: ImportanceResult, shape: Shape) => void): void {
  fc.assert(
    fc.property(shapeArb, (shape) => {
      const catalog = buildCatalog(shape);
      check(catalog, computeImportance(catalog, P), shape);
    }),
    RUNS,
  );
}

/** Independent oracle for Y: the most recent PYQ_YEARS_WINDOW distinct years with a qualifying paper. */
function oracleYears(catalog: ImportanceCatalog): number[] {
  const years = new Set<number>();
  for (const p of catalog.papers) {
    const mapped = sum(p.questions.filter((q) => q.topicIds.length > 0).map((q) => q.marks));
    if (mapped / p.totalMarks >= IP.mappingMin) years.add(Number(p.examOn.slice(0, 4)));
  }
  return [...years].sort((a, b) => b - a).slice(0, IP.pyqYearsWindow);
}

/** Independent oracle for opp_i (Q-14, Q-18). */
function oracleOpportunities(catalog: ImportanceCatalog, introducedOn: LocalDate): number {
  const window = new Set(oracleYears(catalog));
  const years = new Set<number>();
  for (const p of catalog.papers) {
    const year = Number(p.examOn.slice(0, 4));
    const mapped = sum(p.questions.filter((q) => q.topicIds.length > 0).map((q) => q.marks));
    if (window.has(year) && mapped / p.totalMarks >= IP.mappingMin && toDayNumber(p.examOn) >= toDayNumber(introducedOn)) years.add(year);
  }
  return years.size;
}

describe('D-05 §12 invariants (property-based)', () => {
  it('1: weights are finite and ≥ 0, and sum to 1 within 1e-9 at the chapter level and within every chapter', () => {
    forEachCatalog((_, r) => {
      for (const { items } of levels(r)) {
        for (const item of items) assert.ok(Number.isFinite(item.weight) && item.weight >= 0, `${item.id}: ${item.weight}`);
        assert.ok(Math.abs(sum(items.map((i) => i.weight)) - 1) <= TOL);
      }
    });
  });

  it('7: deterministic — the same catalog and parameters give identical results', () => {
    forEachCatalog((catalog, r) => {
      assert.deepEqual(computeImportance(catalog, P), r);
    });
  });

  it('Q-18: Y is the most recent ≤ 10 distinct qualifying exam years; sufficiency is |Y| ≥ 3', () => {
    forEachCatalog((catalog, r) => {
      assert.deepEqual([...r.qualifyingYears], oracleYears(catalog));
      const fellBack = r.reasons.some((x) => x.code === 'IMP_PYQ_NO_OBSERVABLE_HISTORY' && x.subject === null);
      assert.equal(r.chapterLevel.pyqSufficient, r.qualifyingYears.length >= IP.pyqMinYears && !fellBack);
    });
  });

  it('12 (Q-14, Q-17): opp_i counts qualifying years in Y with a paper on/after E_i; isNew ⇔ opp_i < 3', () => {
    forEachCatalog((catalog, r) => {
      for (const chapter of catalog.chapters) {
        const c = r.chapters.find((x) => x.id === chapter.id);
        assert.ok(c !== undefined);
        assert.equal(c.opportunities, oracleOpportunities(catalog, chapter.firstAppearedOn));
        assert.equal(c.isNew, c.opportunities < IP.pyqMinYears);
        for (const topic of chapter.topics) {
          const t: WeightedItem | undefined = c.topics.items.find((x) => x.id === topic.id);
          assert.ok(t !== undefined);
          assert.equal(t.opportunities, oracleOpportunities(catalog, topic.firstAppearedOn));
          assert.equal(t.isNew, t.opportunities < IP.pyqMinYears);
        }
      }
    });
  });

  it('11: when PYQ is used, PYQ shares sum to 1 within 1e-9 and new items get exactly their neutral share', () => {
    forEachCatalog((_, r) => {
      for (const { level, items } of levels(r)) {
        if (!level.pyqSufficient) {
          assert.ok(items.every((i) => i.pyqShare === null));
          continue;
        }
        assert.ok(Math.abs(sum(items.map((i) => i.pyqShare ?? Number.NaN)) - 1) <= TOL);
        for (const item of items) {
          if (!item.isNew) continue;
          const neutral = item.officialShare === null ? 1 / items.length : item.officialShare;
          assert.ok(Math.abs((item.pyqShare ?? Number.NaN) - neutral) <= TOL);
        }
      }
    });
  });

  it('9: official shares, when available, are ≥ 0 and sum to 1; otherwise every official share is null', () => {
    forEachCatalog((_, r) => {
      for (const { level, items } of levels(r)) {
        if (level.officialAvailable) {
          assert.ok(items.every((i) => i.officialShare !== null && i.officialShare >= 0));
          assert.ok(Math.abs(sum(items.map((i) => i.officialShare ?? Number.NaN)) - 1) <= TOL);
        } else {
          assert.ok(items.every((i) => i.officialShare === null));
        }
      }
    });
  });

  it('2, 3, 4: weights follow the basis — official exact; official+pyq between; pyq ≥ floor-derived bound; uniform equal', () => {
    forEachCatalog((_, r) => {
      for (const { level, items } of levels(r)) {
        const n = items.length;
        for (const item of items) {
          switch (level.basis) {
            case 'official':
              assert.ok(Math.abs(item.weight - (item.officialShare ?? Number.NaN)) <= TOL);
              break;
            case 'official+pyq': {
              const o = item.officialShare ?? Number.NaN;
              const p = item.pyqShare ?? Number.NaN;
              assert.ok(item.weight >= Math.min(o, p) - TOL && item.weight <= Math.max(o, p) + TOL);
              break;
            }
            case 'pyq':
              // I_c ≥ FLOOR / Σ(before normalization), and Σ(before) ≤ 1 + FLOOR · n.
              assert.ok(item.weight >= IP.floorFractionOfUniform / n / (1 + IP.floorFractionOfUniform) - TOL);
              break;
            case 'uniform':
              assert.ok(Math.abs(item.weight - 1 / n) <= TOL);
              break;
          }
        }
      }
    });
  });

  it('basis follows availability and sufficiency (§3.4)', () => {
    forEachCatalog((_, r) => {
      for (const { level } of levels(r)) {
        const expected = level.officialAvailable ? (level.pyqSufficient ? 'official+pyq' : 'official') : level.pyqSufficient ? 'pyq' : 'uniform';
        assert.equal(level.basis, expected);
      }
    });
  });

  it('5: importance depends only on proportions — scaling every mark ×3 changes nothing', () => {
    fc.assert(
      fc.property(shapeArb, (shape) => {
        const a = computeImportance(buildCatalog(shape, 1), P);
        const b = computeImportance(buildCatalog(shape, 3), P);
        assert.deepEqual(b.qualifyingYears, a.qualifyingYears);
        levels(a).forEach(({ items }, l) => {
          const other = levels(b)[l];
          assert.ok(other !== undefined);
          items.forEach((item, i) => assert.ok(Math.abs(item.weight - (other.items[i]?.weight ?? Number.NaN)) <= TOL));
        });
      }),
      RUNS,
    );
  });

  it('a non-qualifying paper (mapping < MAPPING_MIN) contributes nothing', () => {
    fc.assert(
      fc.property(shapeArb, dateArb, (shape, date) => {
        const catalog = buildCatalog(shape);
        const firstTopic = catalog.chapters[0]?.topics[0]?.id ?? 't0';
        const lowMapping: PyqPaper = { id: 'low', examOn: date, totalMarks: 100, questions: [{ marks: 79, topicIds: [firstTopic] }] };
        const base = computeImportance(catalog, P);
        const withLow = computeImportance({ ...catalog, papers: [...catalog.papers, lowMapping] }, P);
        assert.deepEqual(withLow.chapters, base.chapters);
        assert.ok(withLow.reasons.some((x) => x.code === 'IMP_YEAR_EXCLUDED_LOW_MAPPING' && x.subject === 'low'));
      }),
      RUNS,
    );
  });

  it('no official data and fewer than 3 qualifying years → uniform chapter weights (§6)', () => {
    fc.assert(
      fc.property(shapeArb, (shape) => {
        const catalog = buildCatalog({ ...shape, chapterFigures: shape.chapterFigures.map(() => null), sectionOf: shape.sectionOf.map(() => -1) });
        const r = computeImportance(catalog, P);
        if (r.qualifyingYears.length < IP.pyqMinYears) {
          assert.equal(r.chapterLevel.basis, 'uniform');
          r.chapters.forEach((c) => assert.ok(Math.abs(c.weight - 1 / r.chapters.length) <= TOL));
        }
      }),
      RUNS,
    );
  });

  it('non-vacuity guard: the seeded catalogs exercise every basis, new items, both fallbacks and the official checks', () => {
    const seen = new Set<string>();
    for (const shape of fc.sample(shapeArb, { seed: PROPERTY_SEED, numRuns: RUNS.numRuns })) {
      const r = computeImportance(buildCatalog(shape), P);
      for (const { level, items } of levels(r)) {
        seen.add(`basis:${level.basis}`);
        if (items.some((i) => i.isNew) && level.pyqSufficient) seen.add('new-item-neutral');
      }
      for (const x of r.reasons) seen.add(x.code);
    }
    for (const expected of [
      'basis:official+pyq',
      'basis:official',
      'basis:pyq',
      'basis:uniform',
      'new-item-neutral',
      'IMP_PYQ_NO_OBSERVABLE_HISTORY',
      'IMP_OFFICIAL_INCOMPLETE',
      'IMP_ZERO_OFFICIAL_FLAGGED',
      'IMP_SECTION_EQUAL_SPLIT',
      'IMP_RANGE_MIDPOINT',
      'IMP_YEAR_EXCLUDED_LOW_MAPPING',
    ]) {
      assert.ok(seen.has(expected), `never generated: ${expected}`);
    }
  });
});
