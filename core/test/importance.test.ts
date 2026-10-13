/** D-05 unit tests: worked examples (§10), boundary rows (§5), official data (Q-11), PYQ windows (Q-12, Q-14, Q-17, Q-18). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvalidCatalogError, InvalidInputError } from '../src/errors.ts';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import {
  computeImportance,
  type ChapterInput,
  type ImportanceCatalog,
  type ImportanceResult,
  type OfficialFigure,
  type OfficialSection,
  type PyqPaper,
  type PyqQuestion,
  type TopicInput,
} from '../src/importance/importance.ts';
import { parseLocalDate, type LocalDate } from '../src/time/local-date.ts';
import { assertClose } from './support.ts';

const OLD: LocalDate = parseLocalDate('2000-01-01');
const d = (iso: string): LocalDate => parseLocalDate(iso);

const marks = (min: number, max = min): OfficialFigure => ({ marks: { min, max }, questionCount: null, percent: null });
const percent = (value: number): OfficialFigure => ({ marks: null, questionCount: null, percent: { min: value, max: value } });

function topic(id: string, opts: { firstAppearedOn?: LocalDate; official?: OfficialFigure | null } = {}): TopicInput {
  return { id, firstAppearedOn: opts.firstAppearedOn ?? OLD, officialFigure: opts.official ?? null };
}

/** A chapter; by default one topic `<id>.t` introduced long ago. */
function chapter(
  id: string,
  opts: { official?: OfficialFigure | null; firstAppearedOn?: LocalDate; topics?: TopicInput[] } = {},
): ChapterInput {
  return {
    id,
    firstAppearedOn: opts.firstAppearedOn ?? OLD,
    officialFigure: opts.official ?? null,
    topics: opts.topics ?? [topic(`${id}.t`)],
  };
}

/** A paper with one question per (topic → marks) entry, plus optional unmapped marks. */
function paper(id: string, examOn: string, byTopic: Record<string, number>, unmappedMarks = 0): PyqPaper {
  const questions: PyqQuestion[] = Object.entries(byTopic).map(([topicId, m]) => ({ marks: m, topicIds: [topicId] }));
  if (unmappedMarks > 0) questions.push({ marks: unmappedMarks, topicIds: [] });
  const total = questions.reduce((s, q) => s + q.marks, 0);
  return { id, examOn: d(examOn), totalMarks: total, questions };
}

/** Papers for single-topic chapters c1..cn: `rows[k]` are chapter marks of the paper in `years[k]`. */
function chapterPapers(ids: string[], years: number[], rows: number[][]): PyqPaper[] {
  return years.map((year, k) => {
    const row = rows[k] ?? [];
    const byTopic: Record<string, number> = {};
    ids.forEach((id, i) => {
      const m = row[i] ?? 0;
      if (m > 0) byTopic[`${id}.t`] = m;
    });
    return paper(`p${year}`, `${year}-03-01`, byTopic);
  });
}

function compute(catalog: Partial<ImportanceCatalog> & { chapters: ChapterInput[] }): ImportanceResult {
  return computeImportance({ sections: [], papers: [], ...catalog }, P);
}

const weights = (r: ImportanceResult): number[] => r.chapters.map((c) => c.weight);
const codes = (r: ImportanceResult): string[] => r.reasons.map((x) => x.code);

function assertWeights(actual: readonly number[], expected: readonly number[], tolerance = 1e-9): void {
  assert.equal(actual.length, expected.length);
  actual.forEach((v, i) => assertClose(v, expected[i] ?? Number.NaN, tolerance, `weight[${i}]`));
}

function chapterTopics(r: ImportanceResult, chapterId: string) {
  const c = r.chapters.find((x) => x.id === chapterId);
  assert.ok(c !== undefined, `chapter ${chapterId}`);
  return c.topics;
}

const C4 = ['c1', 'c2', 'c3', 'c4'];
const C5 = ['c1', 'c2', 'c3', 'c4', 'c5'];

describe('D-05 §10 worked examples', () => {
  it('Example 1: both signals, sufficient PYQ → [0.35, 0.25, 0.225, 0.175]', () => {
    const r = compute({
      chapters: [chapter('c1', { official: marks(30) }), chapter('c2', { official: marks(30) }), chapter('c3', { official: marks(20) }), chapter('c4', { official: marks(20) })],
      papers: chapterPapers(C4, [2021, 2022, 2023], [[40, 20, 25, 15], [35, 25, 20, 20], [45, 15, 30, 10]]),
    });
    assert.equal(r.chapterLevel.basis, 'official+pyq');
    assertWeights(r.chapters.map((c) => c.pyqShare ?? Number.NaN), [0.4, 0.2, 0.25, 0.15]);
    assertWeights(weights(r), [0.35, 0.25, 0.225, 0.175]);
    assert.deepEqual(r.qualifyingYears, [2023, 2022, 2021]);
  });

  it('Example 2: a paper mapping only 70% is excluded; 2 qualifying years → official only', () => {
    const papers = chapterPapers(C4, [2021, 2022], [[40, 20, 25, 15], [35, 25, 20, 20]]);
    papers.push(paper('p2023', '2023-03-01', { 'c1.t': 30, 'c2.t': 20, 'c3.t': 10, 'c4.t': 10 }, 30));
    const r = compute({
      chapters: [chapter('c1', { official: marks(30) }), chapter('c2', { official: marks(30) }), chapter('c3', { official: marks(20) }), chapter('c4', { official: marks(20) })],
      papers,
    });
    assert.equal(r.chapterLevel.basis, 'official');
    assert.equal(r.chapterLevel.pyqSufficient, false);
    assertWeights(weights(r), [0.3, 0.3, 0.2, 0.2]);
    assert.deepEqual(r.qualifyingYears, [2022, 2021]);
    const excluded = r.reasons.find((x) => x.code === 'IMP_YEAR_EXCLUDED_LOW_MAPPING');
    assert.equal(excluded?.subject, 'p2023');
    assertClose(excluded?.values['mappedFraction'] ?? Number.NaN, 0.7);
    assert.ok(codes(r).includes('IMP_BASIS_OFFICIAL_ONLY_PYQ_INSUFFICIENT'));
  });

  it('Example 3: no official weightage, PYQ sufficient, floor 0.10 → [0.364, 0.273, 0.182, 0.091, 0.091]', () => {
    const r = compute({ chapters: C5.map((id) => chapter(id)), papers: chapterPapers(C5, [2021, 2022, 2023], Array(3).fill([40, 30, 20, 10, 0])) });
    assert.equal(r.chapterLevel.basis, 'pyq');
    assertWeights(weights(r), [0.4 / 1.1, 0.3 / 1.1, 0.2 / 1.1, 0.1 / 1.1, 0.1 / 1.1]);
    assertWeights(weights(r), [0.364, 0.273, 0.182, 0.091, 0.091], 1e-3);
    // Ch5 (0.00) is floored; Ch4 sits exactly at the floor, so rounding may count it too. The weights are identical either way.
    assert.ok((r.reasons.find((x) => x.code === 'IMP_BASIS_PYQ_ONLY_FLOOR_APPLIED')?.values['flooredItems'] ?? 0) >= 1);
  });

  it('Example 4: section-level official weightage with equal split → [0.40, 0.25, 0.35]', () => {
    const sections: OfficialSection[] = [
      { id: 'A', figure: percent(60), chapterIds: ['c1', 'c2'] },
      { id: 'B', figure: percent(40), chapterIds: ['c3'] },
    ];
    const ids = ['c1', 'c2', 'c3'];
    const r = compute({ chapters: ids.map((id) => chapter(id)), sections, papers: chapterPapers(ids, [2021, 2022, 2023], Array(3).fill([50, 20, 30])) });
    assertWeights(r.chapters.map((c) => c.officialShare ?? Number.NaN), [0.3, 0.3, 0.4]);
    assertWeights(weights(r), [0.4, 0.25, 0.35]);
    assert.ok(r.reasons.some((x) => x.code === 'IMP_SECTION_EQUAL_SPLIT' && x.subject === 'A'));
  });

  it('Example 5: a new chapter keeps its full official weight → [0.3125, 0.2375, 0.20, 0.25]', () => {
    const r = compute({
      chapters: [
        chapter('c1', { official: marks(25) }),
        chapter('c2', { official: marks(25) }),
        chapter('c3', { official: marks(25) }),
        chapter('c4', { official: marks(25), firstAppearedOn: d('2025-01-01') }),
      ],
      papers: chapterPapers(C4, [2021, 2022, 2023, 2024, 2025], Array(5).fill([50, 30, 20, 0])),
    });
    const c4 = r.chapters[3];
    assert.ok(c4 !== undefined);
    assert.equal(c4.opportunities, 1);
    assert.equal(c4.isNew, true);
    assertWeights(r.chapters.map((c) => c.pyqShare ?? Number.NaN), [0.375, 0.225, 0.15, 0.25]);
    assertWeights(weights(r), [0.3125, 0.2375, 0.2, 0.25]);
    assert.ok(r.reasons.some((x) => x.code === 'IMP_NEW_CHAPTER_NEUTRAL_PYQ' && x.subject === 'c4'));
  });

  describe('Example 6: incomplete vs. mixed official weightage (Q-11)', () => {
    const pyq = Array(3).fill([30, 25, 15, 20, 10]);
    const listed = (): ChapterInput[] => [
      chapter('c1', { official: marks(30) }),
      chapter('c2', { official: marks(20) }),
      chapter('c3', { official: marks(10) }),
      chapter('c4'),
      chapter('c5'),
    ];

    it('incomplete: unlisted chapters are never read as 0 → official unavailable, PYQ basis', () => {
      const r = compute({ chapters: listed(), papers: chapterPapers(C5, [2021, 2022, 2023], pyq) });
      assert.equal(r.chapterLevel.officialAvailable, false);
      assert.ok(codes(r).includes('IMP_OFFICIAL_INCOMPLETE'));
      assert.equal(r.chapterLevel.basis, 'pyq');
      assertWeights(weights(r), [0.3, 0.25, 0.15, 0.2, 0.1]);
    });

    it('incomplete and PYQ insufficient → uniform 0.20 each', () => {
      const r = compute({ chapters: listed(), papers: chapterPapers(C5, [2021, 2022], pyq) });
      assert.equal(r.chapterLevel.basis, 'uniform');
      assertWeights(weights(r), [0.2, 0.2, 0.2, 0.2, 0.2]);
    });

    it('mixed: a 40-mark section covering Ch4/Ch5 completes coverage → [0.30, 0.225, 0.125, 0.20, 0.15]', () => {
      const r = compute({
        chapters: listed(),
        sections: [{ id: 'B', figure: marks(40), chapterIds: ['c4', 'c5'] }],
        papers: chapterPapers(C5, [2021, 2022, 2023], pyq),
      });
      assertWeights(r.chapters.map((c) => c.officialShare ?? Number.NaN), [0.3, 0.2, 0.1, 0.2, 0.2]);
      assertWeights(weights(r), [0.3, 0.225, 0.125, 0.2, 0.15]);
    });
  });

  describe('Example 7: topic weights (Q-12)', () => {
    const net = (nat: TopicInput = topic('nat')): ChapterInput => chapter('net', { topics: [topic('ip'), topic('routing'), nat] });
    const twoMark = (n: number, topicId: string): PyqQuestion[] => Array.from({ length: n }, () => ({ marks: 2, topicIds: [topicId] }));

    it('year shares averaged, 2022 (no chapter marks) excluded, multi-topic split 1/1 → ω ≈ [0.375, 0.469, 0.156]', () => {
      const papers: PyqPaper[] = [
        { id: 'p2021', examOn: d('2021-03-01'), totalMarks: 30, questions: [...twoMark(5, 'ip'), ...twoMark(5, 'routing'), { marks: 10, topicIds: ['other.t'] }] },
        { id: 'p2022', examOn: d('2022-03-01'), totalMarks: 10, questions: [{ marks: 10, topicIds: ['other.t'] }] },
        {
          id: 'p2023',
          examOn: d('2023-03-01'),
          totalMarks: 20,
          questions: [
            { marks: 2, topicIds: ['ip'] },
            { marks: 4, topicIds: ['routing'] },
            { marks: 2, topicIds: ['nat'] },
            { marks: 2, topicIds: ['routing', 'nat'] },
            { marks: 10, topicIds: ['other.t'] },
          ],
        },
        { id: 'p2024', examOn: d('2024-03-01'), totalMarks: 20, questions: [{ marks: 5, topicIds: ['ip'] }, { marks: 5, topicIds: ['routing'] }, { marks: 10, topicIds: ['other.t'] }] },
      ];
      const t = chapterTopics(compute({ chapters: [net(), chapter('other')], papers }), 'net');
      assert.equal(t.basis, 'pyq');
      assertWeights(t.items.map((x) => x.pyqShare ?? Number.NaN), [0.4, 0.5, 0.1]);
      assertWeights(t.items.map((x) => x.weight), [0.4 / (0.9 + 1 / 6), 0.5 / (0.9 + 1 / 6), 1 / 6 / (0.9 + 1 / 6)]);
      assertWeights(t.items.map((x) => x.weight), [0.375, 0.469, 0.156], 1e-3);
    });

    it('NAT introduced last year (opp = 1): neutral 1/3, IP/Routing rescaled to fill 2/3 → [0.30, 0.367, 0.333]', () => {
      const papers = [2021, 2022, 2023, 2024, 2025].map((y) => paper(`p${y}`, `${y}-03-01`, { ip: 45, routing: 55 }));
      const t = chapterTopics(compute({ chapters: [net(topic('nat', { firstAppearedOn: d('2024-06-01') }))], papers: papers.map(splitInTwo) }), 'net');
      assert.equal(t.items[2]?.opportunities, 1);
      assertWeights(t.items.map((x) => x.weight), [0.3, 0.55 * (2 / 3), 1 / 3]);
    });

    it('degenerate: every observable share 0, NAT new → PYQ insufficient, uniform; NAT keeps 1/3', () => {
      const papers = [
        ...[2020, 2021, 2022, 2023].map((y) => paper(`p${y}`, `${y}-03-01`, { 'other.t': 10 })),
        ...[2024, 2025].map((y) => ({ id: `p${y}`, examOn: d(`${y}-03-01`), totalMarks: 10, questions: twoMark(5, 'nat') })),
      ];
      const r = compute({ chapters: [net(topic('nat', { firstAppearedOn: d('2024-01-01') })), chapter('other')], papers });
      const t = chapterTopics(r, 'net');
      assert.equal(t.pyqSufficient, false);
      assert.equal(t.basis, 'uniform');
      assertWeights(t.items.map((x) => x.weight), [1 / 3, 1 / 3, 1 / 3]);
      assert.ok(r.reasons.some((x) => x.code === 'IMP_PYQ_NO_OBSERVABLE_HISTORY' && x.subject === 'net'));
    });
  });

  describe('Example 8: counting newness (Q-14) and the post-introduction window (Q-17)', () => {
    const E = d('2022-06-01');
    const two = (topicId: string, total: number): PyqQuestion[] => [{ marks: total / 2, topicIds: [topicId] }, { marks: total / 2, topicIds: [topicId] }];
    const base: PyqPaper[] = [
      { id: 'p2021', examOn: d('2021-03-01'), totalMarks: 10, questions: [...two('ip', 9)] },
      { id: 'p2022', examOn: d('2022-02-01'), totalMarks: 20, questions: [...two('ip', 17)] },
      { id: 'p2023', examOn: d('2023-02-01'), totalMarks: 10, questions: [...two('ip', 9)] },
      { id: 'p2024', examOn: d('2024-02-01'), totalMarks: 10, questions: [...two('ip', 5), { marks: 2, topicIds: ['nat'] }] },
      { id: 'p2025', examOn: d('2025-02-01'), totalMarks: 20, questions: [...two('ip', 15), { marks: 4, topicIds: ['nat'] }] },
    ];
    const net = chapter('net', { topics: [topic('ip'), topic('nat', { firstAppearedOn: E })] });

    it('opp_NAT = 2: pre-E and non-qualifying papers do not count; a zero-mark qualifying year does', () => {
      const r = compute({ chapters: [net], papers: base });
      assert.deepEqual(r.qualifyingYears, [2025, 2023, 2022, 2021]);
      const nat = chapterTopics(r, 'net').items[1];
      assert.equal(nat?.opportunities, 2);
      assert.equal(nat?.isNew, true);
    });

    it('with a 2026 paper opp_NAT = 3 (observable); 2023 counts as 0, 2021/2022 are excluded, not zeros', () => {
      const papers = [...base, { id: 'p2026', examOn: d('2026-02-01'), totalMarks: 10, questions: [{ marks: 5, topicIds: ['ip'] }, { marks: 5, topicIds: ['nat'] }] }];
      const t = chapterTopics(compute({ chapters: [net], papers }), 'net');
      const [ip, nat] = t.items;
      assert.equal(nat?.opportunities, 3);
      assert.equal(nat?.isNew, false);
      // NAT history over {2023: 0, 2025: 4/19, 2026: 0.5}; IP over {2021: 1, 2022: 1, 2023: 1, 2025: 15/19, 2026: 0.5}.
      const natHistory = (0 + 4 / 19 + 0.5) / 3;
      const ipHistory = (1 + 1 + 1 + 15 / 19 + 0.5) / 5;
      assertClose(nat?.pyqShare ?? Number.NaN, natHistory / (natHistory + ipHistory));
      assertClose(ip?.pyqShare ?? Number.NaN, ipHistory / (natHistory + ipHistory));
    });
  });

  it('Example 9: chapter post-introduction window, N empty rescale → [0.328, 0.297, 0.1875, 0.1875]', () => {
    const rows = [[50, 30, 20, 0], [40, 40, 20, 0], ...Array(4).fill([30, 30, 20, 20])];
    const r = compute({
      chapters: [chapter('c1'), chapter('c2'), chapter('c3'), chapter('c4', { firstAppearedOn: d('2022-01-01') })],
      papers: chapterPapers(C4, [2020, 2021, 2022, 2023, 2024, 2025], rows),
    });
    assert.equal(r.chapters[3]?.opportunities, 4);
    assert.equal(r.chapterLevel.basis, 'pyq');
    assertWeights(r.chapters.map((c) => c.pyqShare ?? Number.NaN), [0.328125, 0.296875, 0.1875, 0.1875]);
    assertWeights(weights(r), [0.328125, 0.296875, 0.1875, 0.1875]);
  });
});

/** Splits every single-topic question into two equal questions (to reach the topic question minimum). */
function splitInTwo(p: PyqPaper): PyqPaper {
  return { ...p, questions: p.questions.flatMap((q) => [{ ...q, marks: q.marks / 2 }, { ...q, marks: q.marks / 2 }]) };
}

describe('D-05 §5 boundary conditions', () => {
  it('single-chapter exam: I = 1', () => {
    assertWeights(weights(compute({ chapters: [chapter('c1')] })), [1]);
    assertWeights(weights(compute({ chapters: [chapter('c1', { official: marks(80) })], papers: chapterPapers(['c1'], [2021, 2022, 2023], Array(3).fill([10])) })), [1]);
  });

  it('official 0 marks for a listed chapter: respected and flagged (0 if PYQ insufficient, otherwise pyq/2)', () => {
    const chapters = [chapter('c1', { official: marks(0) }), chapter('c2', { official: marks(50) }), chapter('c3', { official: marks(50) })];
    const insufficient = compute({ chapters });
    assertWeights(weights(insufficient), [0, 0.5, 0.5]);
    assert.ok(insufficient.reasons.some((x) => x.code === 'IMP_ZERO_OFFICIAL_FLAGGED' && x.subject === 'c1'));
    const sufficient = compute({ chapters, papers: chapterPapers(['c1', 'c2', 'c3'], [2021, 2022, 2023], Array(3).fill([20, 40, 40])) });
    assertClose(sufficient.chapters[0]?.weight ?? Number.NaN, 0.2 / 2);
  });

  it('official ranges resolve to their midpoint (IMP_RANGE_MIDPOINT)', () => {
    const r = compute({ chapters: [chapter('c1', { official: marks(8, 10) }), chapter('c2', { official: marks(9) })] });
    assertWeights(weights(r), [0.5, 0.5]);
    assert.ok(r.reasons.some((x) => x.code === 'IMP_RANGE_MIDPOINT' && x.subject === 'c1'));
  });

  it('marks are preferred over question counts when every figure has both', () => {
    const both = (m: number, q: number): OfficialFigure => ({ marks: { min: m, max: m }, questionCount: { min: q, max: q }, percent: null });
    const r = compute({ chapters: [chapter('c1', { official: both(30, 1) }), chapter('c2', { official: both(10, 3) })] });
    assertWeights(weights(r), [0.75, 0.25]);
  });

  it('figures with no common measure (marks vs. percent) → official unavailable (IMP_OFFICIAL_INCOMPLETE)', () => {
    const r = compute({ chapters: [chapter('c1', { official: marks(30) }), chapter('c2', { official: percent(70) })] });
    assert.equal(r.chapterLevel.officialAvailable, false);
    assert.ok(codes(r).includes('IMP_OFFICIAL_INCOMPLETE'));
    assert.equal(r.chapterLevel.basis, 'uniform');
  });

  describe('mixed and section data that cannot resolve → official unavailable (Q-11)', () => {
    const three = (): ChapterInput[] => [chapter('c1', { official: marks(30) }), chapter('c2'), chapter('c3')];
    const cases: Array<[string, OfficialSection[]]> = [
      ['a chapter in no section', [{ id: 'S', figure: marks(40), chapterIds: ['c2'] }]],
      ['a chapter in several sections', [{ id: 'S', figure: marks(40), chapterIds: ['c2', 'c3'] }, { id: 'T', figure: marks(30), chapterIds: ['c3'] }]],
      ['a negative section remainder', [{ id: 'S', figure: marks(20), chapterIds: ['c1', 'c2', 'c3'] }]],
      ['a section figure its chapters cannot absorb', [{ id: 'S', figure: marks(70), chapterIds: ['c1'] }, { id: 'T', figure: marks(30), chapterIds: ['c2', 'c3'] }]],
    ];
    for (const [name, sections] of cases) {
      it(name, () => {
        const r = compute({ chapters: three(), sections });
        assert.equal(r.chapterLevel.officialAvailable, false);
        assert.ok(codes(r).includes('IMP_OFFICIAL_INCOMPLETE'));
      });
    }

    it('a section minus its own-figure chapters splits the remainder equally', () => {
      const r = compute({ chapters: three(), sections: [{ id: 'S', figure: marks(100), chapterIds: ['c1', 'c2', 'c3'] }] });
      assertWeights(weights(r), [0.3, 0.35, 0.35]);
    });
  });

  it('topic official weightage partially published → unavailable for that chapter, never zeros (Q-11)', () => {
    const c = chapter('c1', { topics: [topic('a', { official: marks(6) }), topic('b')] });
    const r = compute({ chapters: [c] });
    const t = chapterTopics(r, 'c1');
    assert.equal(t.officialAvailable, false);
    assert.ok(r.reasons.some((x) => x.code === 'IMP_OFFICIAL_INCOMPLETE' && x.subject === 'c1'));
    assertWeights(t.items.map((x) => x.weight), [0.5, 0.5]);
    const full = chapterTopics(compute({ chapters: [chapter('c1', { topics: [topic('a', { official: marks(6) }), topic('b', { official: marks(2) })] })] }), 'c1');
    assertWeights(full.items.map((x) => x.weight), [0.75, 0.25]);
  });

  it('published official figures summing to 0 → unavailable, flagged, no division by zero', () => {
    const r = compute({ chapters: [chapter('c1', { official: marks(0) }), chapter('c2', { official: marks(0) })] });
    assert.equal(r.chapterLevel.officialAvailable, false);
    assert.ok(r.reasons.some((x) => x.code === 'IMP_ZERO_OFFICIAL_FLAGGED' && x.subject === null));
    assertWeights(weights(r), [0.5, 0.5]);
    const topicsZero = chapterTopics(compute({ chapters: [chapter('c1', { topics: [topic('a', { official: marks(0) }), topic('b', { official: marks(0) })] })] }), 'c1');
    assert.equal(topicsZero.officialAvailable, false);
  });

  it('all PYQ papers fail the mapping threshold → PYQ insufficient → official', () => {
    const papers = [2021, 2022, 2023].map((y) => paper(`p${y}`, `${y}-03-01`, { 'c1.t': 30, 'c2.t': 40 }, 30));
    const r = compute({ chapters: [chapter('c1', { official: marks(50) }), chapter('c2', { official: marks(50) })], papers });
    assert.deepEqual(r.qualifyingYears, []);
    assert.equal(r.chapterLevel.basis, 'official');
    assert.equal(r.reasons.filter((x) => x.code === 'IMP_YEAR_EXCLUDED_LOW_MAPPING').length, 3);
  });

  it('mapping exactly MAPPING_MIN qualifies', () => {
    const papers = [2021, 2022, 2023].map((y) => paper(`p${y}`, `${y}-03-01`, { 'c1.t': 40, 'c2.t': 40 }, 20));
    assert.equal(compute({ chapters: [chapter('c1'), chapter('c2')], papers }).qualifyingYears.length, 3);
  });

  it('exactly 3 qualifying years is sufficient; 2 is not (distinct years, Q-18)', () => {
    const ids = ['c1', 'c2'];
    assert.equal(compute({ chapters: ids.map((id) => chapter(id)), papers: chapterPapers(ids, [2021, 2022, 2023], Array(3).fill([60, 40])) }).chapterLevel.pyqSufficient, true);
    assert.equal(compute({ chapters: ids.map((id) => chapter(id)), papers: chapterPapers(ids, [2021, 2022], Array(2).fill([60, 40])) }).chapterLevel.pyqSufficient, false);
  });

  it('several qualifying papers in one calendar year count as one year, with marks pooled (Q-18)', () => {
    const sameYear = ['2024-01-10', '2024-05-10', '2024-11-10'].map((date, i) => paper(`p${i}`, date, { 'c1.t': 50, 'c2.t': 50 }));
    const r = compute({ chapters: [chapter('c1'), chapter('c2')], papers: sameYear });
    assert.deepEqual(r.qualifyingYears, [2024]);
    assert.equal(r.chapterLevel.pyqSufficient, false);
    // Pooling: 2024 = {c1: 10 + 30 = 40 of 50}, 2021/2022 = {c1: 1/2}. Mean c1 = (0.8 + 0.5 + 0.5) / 3 = 0.6.
    const pooled = [
      paper('a', '2024-01-10', { 'c1.t': 10 }),
      paper('b', '2024-06-10', { 'c1.t': 30, 'c2.t': 10 }),
      paper('c', '2021-03-01', { 'c1.t': 5, 'c2.t': 5 }),
      paper('e', '2022-03-01', { 'c1.t': 5, 'c2.t': 5 }),
    ];
    const r2 = compute({ chapters: [chapter('c1'), chapter('c2')], papers: pooled });
    assertClose(r2.chapters[0]?.pyqShare ?? Number.NaN, 0.6);
  });

  it('only the most recent PYQ_YEARS_WINDOW = 10 distinct qualifying years are used', () => {
    const years = Array.from({ length: 12 }, (_, i) => 2014 + i);
    const r = compute({ chapters: [chapter('c1'), chapter('c2')], papers: chapterPapers(['c1', 'c2'], years, years.map((y) => (y < 2016 ? [100, 0] : [50, 50]))) });
    assert.equal(r.qualifyingYears.length, 10);
    assert.equal(r.qualifyingYears.at(-1), 2016);
    assertWeights(weights(r), [0.5, 0.5]);
  });

  it('observable topic whose chapter had no marks in any post-introduction year: pyq_share 0, floor applies', () => {
    const c = chapter('c1', { topics: [topic('a', { firstAppearedOn: d('2023-01-01') }), topic('b')] });
    const papers = [
      ...[2020, 2021, 2022].map((y) => ({ id: `p${y}`, examOn: d(`${y}-03-01`), totalMarks: 10, questions: Array.from({ length: 5 }, () => ({ marks: 2, topicIds: ['b'] })) })),
      ...[2023, 2024, 2025].map((y) => paper(`p${y}`, `${y}-03-01`, { 'other.t': 10 })),
    ];
    const t = chapterTopics(compute({ chapters: [c, chapter('other')], papers }), 'c1');
    assert.equal(t.items[0]?.opportunities, 3);
    assert.equal(t.items[0]?.isNew, false);
    assertWeights(t.items.map((x) => x.pyqShare ?? Number.NaN), [0, 1]);
    assertWeights(t.items.map((x) => x.weight), [0.2, 0.8]);
  });

  it('every observable share 0 with no new items (zero-mark questions) → PYQ insufficient, uniform', () => {
    const c = chapter('c1', { topics: [topic('a'), topic('b')] });
    const papers = [2021, 2022, 2023].map((y) => ({
      id: `p${y}`,
      examOn: d(`${y}-03-01`),
      totalMarks: 10,
      questions: [...Array.from({ length: 4 }, () => ({ marks: 0, topicIds: ['a'] })), { marks: 10, topicIds: ['other.t'] }],
    }));
    const r = compute({ chapters: [c, chapter('other')], papers });
    const t = chapterTopics(r, 'c1');
    assert.equal(t.items.every((x) => !x.isNew), true);
    assert.equal(t.basis, 'uniform');
    assert.ok(r.reasons.some((x) => x.code === 'IMP_PYQ_NO_OBSERVABLE_HISTORY' && x.subject === 'c1'));
  });

  it('every chapter new (opp < 3 for all): PYQ shares are the neutral shares, summing to 1', () => {
    const late = d('2024-01-01');
    const r = compute({
      chapters: [chapter('c1', { firstAppearedOn: late, official: marks(60) }), chapter('c2', { firstAppearedOn: late, official: marks(40) })],
      papers: chapterPapers(['c1', 'c2'], [2021, 2022, 2023, 2024], Array(4).fill([10, 90])),
    });
    assert.equal(r.chapters.every((c) => c.isNew), true);
    assertWeights(r.chapters.map((c) => c.pyqShare ?? Number.NaN), [0.6, 0.4]);
    assertWeights(weights(r), [0.6, 0.4]);
  });

  it('active chapter with no active topic → rejected with CATALOG_CHAPTER_WITHOUT_TOPICS (Q-15)', () => {
    assert.throws(
      () => compute({ chapters: [chapter('c1'), chapter('c2', { topics: [] })] }),
      (e: unknown) => e instanceof InvalidCatalogError && e.code === 'CATALOG_CHAPTER_WITHOUT_TOPICS',
    );
  });

  it('no PYQ at all for a chapter in a sufficient dataset: official/2 with official; the floor without', () => {
    const papers = chapterPapers(['c1', 'c2'], [2021, 2022, 2023], Array(3).fill([100, 0]));
    const withOfficial = compute({ chapters: [chapter('c1', { official: marks(50) }), chapter('c2', { official: marks(50) })], papers });
    assertWeights(weights(withOfficial), [0.75, 0.25]);
    const withoutOfficial = compute({ chapters: [chapter('c1'), chapter('c2')], papers });
    assertWeights(weights(withoutOfficial), [1 / 1.25, 0.25 / 1.25]);
  });

  it('official and PYQ strongly disagree (20% vs 5%) → averaged: 12.5%', () => {
    const r = compute({
      chapters: [chapter('c1', { official: marks(20) }), chapter('c2', { official: marks(80) })],
      papers: chapterPapers(['c1', 'c2'], [2021, 2022, 2023], Array(3).fill([5, 95])),
    });
    assertWeights(weights(r), [0.125, 0.875]);
  });

  it('basis order uniform → pyq → official → official+pyq (§6)', () => {
    const ids = ['c1', 'c2'];
    const papers = chapterPapers(ids, [2021, 2022, 2023], Array(3).fill([70, 30]));
    assert.equal(compute({ chapters: ids.map((id) => chapter(id)) }).chapterLevel.basis, 'uniform');
    assert.equal(compute({ chapters: ids.map((id) => chapter(id)), papers }).chapterLevel.basis, 'pyq');
    const official = ids.map((id) => chapter(id, { official: marks(50) }));
    assert.equal(compute({ chapters: official }).chapterLevel.basis, 'official');
    assert.equal(compute({ chapters: official, papers }).chapterLevel.basis, 'official+pyq');
  });
});

describe('D-05 approved official-data rules (audit Q-23–Q-26)', () => {
  const fig = (m: Partial<Record<'marks' | 'questionCount' | 'percent', number>>): OfficialFigure => ({
    marks: m.marks === undefined ? null : { min: m.marks, max: m.marks },
    questionCount: m.questionCount === undefined ? null : { min: m.questionCount, max: m.questionCount },
    percent: m.percent === undefined ? null : { min: m.percent, max: m.percent },
  });
  const officialShares = (r: ImportanceResult): number[] => r.chapters.map((c) => c.officialShare ?? Number.NaN);
  const unavailable = (r: ImportanceResult): void => {
    assert.equal(r.chapterLevel.officialAvailable, false);
    assert.ok(codes(r).includes('IMP_OFFICIAL_INCOMPLETE'));
    assert.ok(r.chapters.every((c) => c.officialShare === null));
  };

  describe('Q-23: one measure per level — marks, then question counts, then percentages; never combined', () => {
    it('marks when every figure has marks, even if other measures disagree', () => {
      const r = compute({ chapters: [chapter('c1', { official: fig({ marks: 30, questionCount: 1, percent: 10 }) }), chapter('c2', { official: fig({ marks: 10, questionCount: 3, percent: 90 }) })] });
      assertWeights(officialShares(r), [0.75, 0.25]);
    });

    it('question counts when some figure lacks marks but every figure has a count', () => {
      const r = compute({ chapters: [chapter('c1', { official: fig({ marks: 30, questionCount: 3 }) }), chapter('c2', { official: fig({ questionCount: 1 }) })] });
      assertWeights(officialShares(r), [0.75, 0.25]);
    });

    it('percentages when only percentages are common to every figure', () => {
      const r = compute({ chapters: [chapter('c1', { official: fig({ marks: 30, percent: 60 }) }), chapter('c2', { official: fig({ questionCount: 2, percent: 40 }) })] });
      assertWeights(officialShares(r), [0.6, 0.4]);
    });

    it('incompatible units across chapter and section figures → unavailable, never combined', () => {
      unavailable(compute({ chapters: [chapter('c1', { official: fig({ marks: 30 }) }), chapter('c2'), chapter('c3')], sections: [{ id: 'S', figure: fig({ percent: 70 }), chapterIds: ['c2', 'c3'] }] }));
      unavailable(compute({ chapters: [chapter('c1', { official: fig({ marks: 30 }) }), chapter('c2', { official: fig({ questionCount: 4 }) })] }));
    });

    it('applies at topic level: question counts when a topic lacks marks; incompatible → unavailable for that chapter', () => {
      const counts = chapterTopics(compute({ chapters: [chapter('c1', { topics: [topic('a', { official: fig({ marks: 6, questionCount: 3 }) }), topic('b', { official: fig({ questionCount: 1 }) })] })] }), 'c1');
      assertWeights(counts.items.map((x) => x.officialShare ?? Number.NaN), [0.75, 0.25]);
      const mixed = compute({ chapters: [chapter('c1', { topics: [topic('a', { official: fig({ marks: 6 }) }), topic('b', { official: fig({ percent: 50 }) })] })] });
      assert.equal(chapterTopics(mixed, 'c1').officialAvailable, false);
      assert.ok(mixed.reasons.some((x) => x.code === 'IMP_OFFICIAL_INCOMPLETE' && x.subject === 'c1'));
    });
  });

  describe('Q-24: unsectioned chapters contribute their own figure; each section figure counts exactly once', () => {
    it('Example 6, section counted once: T = 40 + 60 = 100, not 130 → [0.30, 0.30, 0.40]', () => {
      const r = compute({
        chapters: [chapter('c1', { official: marks(30) }), chapter('c2'), chapter('c3', { official: marks(40) })],
        sections: [{ id: 'A', figure: marks(60), chapterIds: ['c1', 'c2'] }],
      });
      assertWeights(officialShares(r), [0.3, 0.3, 0.4]);
    });

    it('chapter-level figures only reduce to m_c / Σ m; section-level only to S_k / n_k', () => {
      assertWeights(officialShares(compute({ chapters: [chapter('c1', { official: marks(15) }), chapter('c2', { official: marks(45) })] })), [0.25, 0.75]);
      const sectionsOnly = compute({
        chapters: [chapter('c1'), chapter('c2'), chapter('c3')],
        sections: [{ id: 'A', figure: marks(50), chapterIds: ['c1', 'c2'] }, { id: 'B', figure: marks(50), chapterIds: ['c3'] }],
      });
      assertWeights(officialShares(sectionsOnly), [0.25, 0.25, 0.5]);
    });
  });

  describe('Q-25: an unexplained section residual makes official weightage unavailable, never renormalized', () => {
    it('all section chapters have own figures that fall short of the section figure → unavailable', () => {
      const r = compute({
        chapters: [chapter('c1', { official: marks(30) }), chapter('c2', { official: marks(40) })],
        sections: [{ id: 'A', figure: marks(60), chapterIds: ['c1'] }],
      });
      unavailable(r);
      assert.equal(r.chapterLevel.basis, 'uniform');
      assertWeights(weights(r), [0.5, 0.5]); // not renormalized to 30:40
    });

    it('own figures that exactly account for the section figure → available', () => {
      const r = compute({
        chapters: [chapter('c1', { official: marks(20) }), chapter('c2', { official: marks(40) }), chapter('c3', { official: marks(40) })],
        sections: [{ id: 'A', figure: marks(60), chapterIds: ['c1', 'c2'] }],
      });
      assertWeights(officialShares(r), [0.2, 0.4, 0.4]);
    });

    it('a residual that is only floating-point rounding is treated as 0 (D-22 tolerance)', () => {
      assert.notEqual(30.3 - 10.1 - 20.2, 0); // the raw residual is not exactly zero
      const r = compute({
        chapters: [chapter('c1', { official: percent(10.1) }), chapter('c2', { official: percent(20.2) }), chapter('c3', { official: percent(69.7) })],
        sections: [{ id: 'A', figure: percent(30.3), chapterIds: ['c1', 'c2'] }],
      });
      assert.equal(r.chapterLevel.officialAvailable, true);
      assertWeights(officialShares(r), [0.101, 0.202, 0.697]);
    });

    it('own figures exceeding the section figure (negative remainder) → unavailable', () => {
      unavailable(compute({ chapters: [chapter('c1', { official: marks(50) }), chapter('c2')], sections: [{ id: 'A', figure: marks(40), chapterIds: ['c1', 'c2'] }] }));
    });
  });

  describe('Q-26: a chapter in several sections makes official weightage unavailable', () => {
    it('even when the chapter has its own figure', () => {
      const r = compute({
        chapters: [chapter('c1', { official: marks(30) }), chapter('c2'), chapter('c3')],
        sections: [{ id: 'A', figure: marks(60), chapterIds: ['c1', 'c2'] }, { id: 'B', figure: marks(40), chapterIds: ['c1', 'c3'] }],
      });
      unavailable(r);
      assert.equal(r.chapterLevel.basis, 'uniform');
    });

    it('falls back to the PYQ basis when PYQ is sufficient', () => {
      const r = compute({
        chapters: [chapter('c1'), chapter('c2'), chapter('c3')],
        sections: [{ id: 'A', figure: marks(60), chapterIds: ['c1', 'c2'] }, { id: 'B', figure: marks(40), chapterIds: ['c2', 'c3'] }],
        papers: chapterPapers(['c1', 'c2', 'c3'], [2021, 2022, 2023], Array(3).fill([50, 30, 20])),
      });
      unavailable(r);
      assert.equal(r.chapterLevel.basis, 'pyq');
      assertWeights(weights(r), [0.5, 0.3, 0.2]);
    });
  });

  it('an explicitly published zero is kept and flagged; a missing figure is never read as zero (Q-11 preserved)', () => {
    const zero = compute({ chapters: [chapter('c1', { official: marks(0) }), chapter('c2', { official: marks(10) })] });
    assertWeights(officialShares(zero), [0, 1]);
    assert.ok(zero.reasons.some((x) => x.code === 'IMP_ZERO_OFFICIAL_FLAGGED' && x.subject === 'c1'));
    unavailable(compute({ chapters: [chapter('c1'), chapter('c2', { official: marks(10) })] }));
  });
});

describe('D-05 invalid inputs', () => {
  const c = (): ChapterInput[] => [chapter('c1'), chapter('c2')];
  const cases: Array<[string, () => unknown]> = [
    ['no chapters', () => compute({ chapters: [] })],
    ['duplicate chapter id', () => compute({ chapters: [chapter('c1'), chapter('c1', { topics: [topic('x')] })] })],
    ['duplicate topic id', () => compute({ chapters: [chapter('c1', { topics: [topic('t')] }), chapter('c2', { topics: [topic('t')] })] })],
    ['figure with no published value', () => compute({ chapters: [chapter('c1', { official: { marks: null, questionCount: null, percent: null } })] })],
    ['negative figure', () => compute({ chapters: [chapter('c1', { official: marks(-1) })] })],
    ['range with min > max', () => compute({ chapters: [chapter('c1', { official: marks(10, 8) })] })],
    ['section covering no chapter', () => compute({ chapters: c(), sections: [{ id: 'S', figure: marks(10), chapterIds: [] }] })],
    ['section referencing an unknown chapter', () => compute({ chapters: c(), sections: [{ id: 'S', figure: marks(10), chapterIds: ['zz'] }] })],
    ['paper with totalMarks 0', () => compute({ chapters: c(), papers: [{ id: 'p', examOn: d('2021-03-01'), totalMarks: 0, questions: [] }] })],
    ['question marks exceed totalMarks', () => compute({ chapters: c(), papers: [{ id: 'p', examOn: d('2021-03-01'), totalMarks: 5, questions: [{ marks: 10, topicIds: ['c1.t'] }] }] })],
    ['question mapped to an unknown topic', () => compute({ chapters: c(), papers: [paper('p', '2021-03-01', { nope: 10 })] })],
    ['question mapped to a topic twice', () => compute({ chapters: c(), papers: [{ id: 'p', examOn: d('2021-03-01'), totalMarks: 10, questions: [{ marks: 10, topicIds: ['c1.t', 'c1.t'] }] }] })],
    ['duplicate paper id', () => compute({ chapters: c(), papers: [paper('p', '2021-03-01', { 'c1.t': 5 }), paper('p', '2022-03-01', { 'c1.t': 5 })] })],
  ];
  for (const [name, fn] of cases) {
    it(`rejects: ${name}`, () => {
      assert.throws(fn, InvalidInputError);
    });
  }
});
