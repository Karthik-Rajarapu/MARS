/** D-04 unit tests: worked examples (§10), boundary rows (§5), components (§3.2), update protocol (§3.6). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { InvalidCatalogError, InvalidInputError } from '../src/errors.ts';
import { PARAMETER_SET_V2 as P } from '../src/parameters.ts';
import { computeImportance, type ImportanceResult, type OfficialFigure } from '../src/importance/importance.ts';
import { applyMasteryEvidence, createMasteryState, type MasteryLevel, type MasteryState } from '../src/mastery/mastery.ts';
import { applyRetentionEvidence, createRetentionState, type RetentionState } from '../src/retention/retention.ts';
import {
  aggregateChapterReadiness,
  aggregateOverallReadiness,
  computeReadinessSnapshot,
  evidenceCredit,
  readinessComponentWeights,
  topicComponents,
  topicQuality,
  type AssessedResponse,
  type ReadinessComponents,
  type ReadinessInput,
  type ReadinessLu,
  type ReadinessSnapshot,
  type ReadinessTrigger,
  type TopicBankAvailability,
} from '../src/readiness/readiness.ts';
import { parseLocalDate } from '../src/time/local-date.ts';
import { ENGINE_VERSION } from '../src/version.ts';
import { ANCHOR, assertClose, day } from './support.ts';

const RP = P.readiness;
const OLD = parseLocalDate('2000-01-01');
const marks = (m: number): OfficialFigure => ({ marks: { min: m, max: m }, questionCount: null, percent: null });
const comps = (retention: number, mastery: number, pyq: number, examLevel: number, accuracy: number): ReadinessComponents => ({ retention, mastery, pyq, examLevel, accuracy });
const FULL_BANK = { hasOfficialPyqs: true, hasExamLevelQuestions: true };

/** A real D-05 result whose I_c and ω_t equal the given official figures exactly. */
function importanceOf(spec: Array<{ id: string; importance: number; topics: Array<[string, number]> }>): ImportanceResult {
  return computeImportance(
    {
      chapters: spec.map((c) => ({
        id: c.id,
        firstAppearedOn: OLD,
        officialFigure: marks(c.importance),
        topics: c.topics.map(([id, w]) => ({ id, firstAppearedOn: OLD, officialFigure: marks(w) })),
      })),
      sections: [],
      papers: [],
    },
    P,
  );
}

const fullBank = (imp: ImportanceResult, overrides: Record<string, Partial<TopicBankAvailability>> = {}): TopicBankAvailability[] =>
  imp.chapters.flatMap((c) => c.topics.items.map((t) => ({ topicId: t.id, ...FULL_BANK, ...overrides[t.id] })));

function resp(topicId: string, correct: boolean, o: Partial<AssessedResponse> = {}): AssessedResponse {
  return { topicIds: [topicId], correct, level: 1, source: 'trusted', examEquivalent: false, firstTime: true, baseline: false, ...o };
}
const pyq = (topicId: string, correct: boolean, o: Partial<AssessedResponse> = {}): AssessedResponse => resp(topicId, correct, { level: 3, source: 'official_pyq', ...o });

function retentionState(d: number | null, cumulativeCorrectWeight = 0, cumulativeWeight = cumulativeCorrectWeight): RetentionState {
  return { halfLifeDays: 5, demonstratedRetention: d, cumulativeWeight: d === null ? 0 : Math.max(cumulativeWeight, 1e-9), cumulativeCorrectWeight, lastEvidenceOn: day(1) };
}
function masteryAt(level: MasteryLevel, assessed = true): MasteryState {
  return { ...createMasteryState(), level, levelFourClearedOn: level === 4 ? day(1) : null, lastEventOn: assessed ? day(1) : null };
}
function lu(id: string, topicIds: string[], retention: RetentionState, mastery: MasteryState, highestAvailableLevel: MasteryLevel = 4): ReadinessLu {
  return { id, topicIds, retention, mastery, highestAvailableLevel };
}

function snapshot(o: Partial<ReadinessInput> & { importance: ImportanceResult; trigger: ReadinessTrigger }): ReadinessSnapshot {
  return computeReadinessSnapshot({ bank: fullBank(o.importance), lus: [], responses: [], previous: null, ...o }, P);
}

const assessment = (answeredTopicIds: string[], changedLuIds: string[] = []): ReadinessTrigger => ({ kind: 'assessment', answeredTopicIds, changedLuIds });
const codes = (s: ReadinessSnapshot): string[] => s.reasons.map((r) => r.code);

describe('D-04 §10 worked examples', () => {
  const transport = [
    { topicId: 'tcp', weight: 0.3, components: comps(0.9, 0.75, 0.8, 0.8, 0.9) },
    { topicId: 'congestion', weight: 0.3, components: comps(0.7, 0.5, 0.5, 0.55, 0.7) },
    { topicId: 'udp', weight: 0.2, components: comps(0.95, 1, 0.9, 0.9, 0.95) },
  ];
  const w = readinessComponentWeights(FULL_BANK, RP);
  const transportTopics = [
    ...transport.map((t) => ({ ...t, covered: true, quality: topicQuality(t.components, w) })),
    { topicId: 'socket', weight: 0.2, covered: false, quality: 0, components: null },
  ];

  it('Example 1: q_t, chapter readiness 61%, components, Coverage × Quality, main weakness', () => {
    // The record prints q rounded to 3 decimals; exact values are 0.8275, 0.5875, 0.945.
    [0.828, 0.588, 0.945, 0].forEach((q, i) => assertClose(transportTopics[i]?.quality ?? Number.NaN, q, 1e-3));
    assertClose(transportTopics[0]?.quality ?? Number.NaN, 0.8275);
    assertClose(transportTopics[1]?.quality ?? Number.NaN, 0.5875);
    const c = aggregateChapterReadiness(transportTopics);
    assertClose(c.readiness, 0.6135);
    assertClose(c.coverage, 0.8);
    assert.ok(c.components !== null);
    // Retention 84% · Mastery 72% · PYQ 71% · Exam-level 73% · Quiz accuracy 84%
    assert.deepEqual(
      [c.components.retention, c.components.mastery, c.components.pyq, c.components.examLevel, c.components.accuracy].map((v) => Math.round(v * 100)),
      [84, 72, 71, 73, 84],
    );
    const quality = (0.3 * 0.828 + 0.3 * 0.5875 + 0.2 * 0.945) / 0.8;
    assertClose(c.readiness, c.coverage * quality, 1e-3);
    assert.equal(c.mainWeaknessTopicId, 'congestion');
  });

  it('Example 2: overall 43% (not the naive 40.8% or 54.5%); a quiz on one topic → Transport 0.639, overall 44%', () => {
    const before = aggregateOverallReadiness([
      { importance: 0.25, readiness: 0.614, assessed: true },
      { importance: 0.35, readiness: 0.62, assessed: true },
      { importance: 0.15, readiness: 0.4, assessed: true },
      { importance: 0.25, readiness: 0, assessed: false },
    ]);
    assertClose(before ?? Number.NaN, 0.4305);
    assert.equal(Math.round((before ?? 0) * 100), 43);

    const improved = comps(0.8, 0.5, 0.65, 0.65, 0.78);
    assertClose(topicQuality(improved, w), 0.6705);
    const after = aggregateChapterReadiness(transportTopics.map((t) => (t.topicId === 'congestion' ? { ...t, components: improved, quality: topicQuality(improved, w) } : t)));
    // Exact: 0.3·0.8275 + 0.3·0.6705 + 0.2·0.945 = 0.6384. The record's 0.639 uses q(TCP) rounded to 0.828.
    assertClose(after.readiness, 0.3 * 0.8275 + 0.3 * 0.6705 + 0.2 * 0.945);
    assertClose(after.readiness, 0.639, 1e-3);
    const overall = aggregateOverallReadiness([
      { importance: 0.25, readiness: after.readiness, assessed: true },
      { importance: 0.35, readiness: 0.62, assessed: true },
      { importance: 0.15, readiness: 0.4, assessed: true },
      { importance: 0.25, readiness: 0, assessed: false },
    ]);
    assert.equal(Math.round((overall ?? 0) * 100), 44);
  });

  it('Example 3: content gaps redistribute weight; missing evidence costs the student', () => {
    const c = comps(0.8, 0.5, 0, 0.6, 0.8);
    const noPyq = readinessComponentWeights({ hasOfficialPyqs: false, hasExamLevelQuestions: true }, RP);
    assertClose(noPyq.examLevel, 0.35);
    assertClose(topicQuality(c, noPyq), 0.655);
    const noExam = readinessComponentWeights({ hasOfficialPyqs: false, hasExamLevelQuestions: false }, RP);
    assert.deepEqual([noExam.retention, noExam.mastery, noExam.accuracy].map((v) => Number(v.toFixed(4))), [0.4615, 0.3846, 0.1538]);
    assertClose(topicQuality(c, noExam), 0.685, 1e-3);
    assertClose(topicQuality(c, readinessComponentWeights(FULL_BANK, RP)), 0.535);
    for (const weights of [noPyq, noExam, w]) assertClose(weights.retention + weights.mastery + weights.pyq + weights.examLevel + weights.accuracy, 1);
  });

  it('Example 4: removing Socket API renormalizes ω to 0.375/0.375/0.25 → 0.767; overall 0.469', () => {
    const renormalized = transportTopics.filter((t) => t.topicId !== 'socket').map((t) => ({ ...t, weight: t.weight / 0.8 }));
    const c = aggregateChapterReadiness(renormalized);
    assertClose(c.readiness, 0.6135 / 0.8);
    assertClose(c.coverage, 1);
    const overall = aggregateOverallReadiness([
      { importance: 0.25, readiness: 0.767, assessed: true },
      { importance: 0.35, readiness: 0.62, assessed: true },
      { importance: 0.15, readiness: 0.4, assessed: true },
      { importance: 0.25, readiness: 0, assessed: false },
    ]);
    assertClose(overall ?? Number.NaN, 0.469, 1e-3);
  });

  it('Example 5: one correct official PYQ at L3 on a new topic, built from real D-01/D-03 state → q_t = 0.250', () => {
    const answer = { level: 3 as const, correct: true, source: 'official_pyq' as const, examEquivalent: false, mappedLuCount: 1, firstTime: true };
    const r = applyRetentionEvidence(
      { state: createRetentionState(ANCHOR, P), status: 'active', attemptKind: 'primary_recommended', responses: [{ correct: true, difficulty: null, mappedLuCount: 1 }], assessedOn: day(1), scheduledIntervalDays: 1 },
      P,
    );
    const m = applyMasteryEvidence(
      { state: createMasteryState(), status: 'active', attemptKind: 'primary_recommended', responses: [answer], assessedOn: day(1), anchorOn: ANCHOR, retentionBefore: null, retentionAfter: r.state.demonstratedRetention },
      P,
    );
    assert.equal(m.state.level, 0);
    const imp = importanceOf([{ id: 'c', importance: 1, topics: [['t', 1]] }]);
    const s = snapshot({ importance: imp, lus: [lu('lu', ['t'], r.state, m.state, 4)], responses: [pyq('t', true)], trigger: assessment(['t'], ['lu']) });
    const topic = s.chapters[0]?.topics[0];
    assert.ok(topic?.components != null);
    assert.deepEqual(Object.values(topic.components).map((v) => Number(v.toFixed(3))), [0.333, 0, 0.333, 0.333, 0.333]);
    assertClose(topic.quality, 0.25);
    assertClose(s.overall ?? Number.NaN, 0.25);
  });
});

describe('D-04 §5 boundary conditions', () => {
  const imp = importanceOf([{ id: 'c1', importance: 60, topics: [['a', 1], ['b', 1]] }, { id: 'c2', importance: 40, topics: [['x', 1]] }]);

  it('brand-new journey, no baseline: "not yet assessed" everywhere', () => {
    const s = snapshot({ importance: imp, trigger: { kind: 'syllabus_change' } });
    assert.equal(s.overall, null);
    assert.ok(s.chapters.every((c) => !c.assessed && c.components === null && c.coverage === 0 && c.mainWeaknessTopicId === null));
    assert.ok(s.reasons.some((r) => r.code === 'RDY_NOT_YET_ASSESSED' && r.subject === null));
  });

  it('every covered topic perfect with full evidence and full coverage → readiness 1.0 (achievable)', () => {
    const single = importanceOf([{ id: 'c', importance: 1, topics: [['t', 1]] }]);
    const s = snapshot({
      importance: single,
      lus: [lu('lu', ['t'], retentionState(1, 3), masteryAt(4), 4)],
      responses: [pyq('t', true, { level: 4 }), pyq('t', true, { level: 4 }), pyq('t', true, { level: 4 })],
      trigger: assessment(['t'], ['lu']),
    });
    assertClose(s.overall ?? Number.NaN, 1);
  });

  it('one correct answer on a new topic: q_t ≤ 0.333', () => {
    const single = importanceOf([{ id: 'c', importance: 1, topics: [['t', 1]] }]);
    const s = snapshot({ importance: single, lus: [lu('lu', ['t'], retentionState(1, 1), masteryAt(0))], responses: [resp('t', true)], trigger: assessment(['t'], ['lu']) });
    assert.ok((s.chapters[0]?.topics[0]?.quality ?? 1) <= 1 / 3 + 1e-12);
  });

  it('answered but all wrong on a new topic whose LUs have no evidence: covered with q_t = 0; readiness unchanged; coverage rises', () => {
    const first = snapshot({ importance: imp, responses: [resp('a', true)], trigger: assessment(['a']) });
    const second = snapshot({ importance: imp, responses: [resp('a', true), resp('b', false)], trigger: assessment(['b']), previous: first });
    const before = first.chapters[0];
    const after = second.chapters[0];
    assert.ok(before !== undefined && after !== undefined);
    assert.equal(after.topics[1]?.covered, true);
    assert.equal(after.topics[1]?.quality, 0);
    assertClose(after.readiness, before.readiness);
    assert.ok(after.coverage > before.coverage);
    assert.ok(second.reasons.some((r) => r.code === 'RDY_COVERAGE_GAINED' && r.subject === 'b'));
  });

  it('an exited LU contributes its frozen D and level 4 unchanged', () => {
    const single = importanceOf([{ id: 'c', importance: 1, topics: [['t', 1]] }]);
    const frozen = lu('lu', ['t'], retentionState(0.9, 5), masteryAt(4), 4);
    const s1 = snapshot({ importance: single, lus: [frozen], responses: [resp('t', true)], trigger: assessment(['t']) });
    assertClose(s1.chapters[0]?.topics[0]?.components?.retention ?? Number.NaN, 0.9);
    assert.equal(s1.chapters[0]?.topics[0]?.components?.mastery, 1);
  });

  it('an LU mapped to topics in two chapters contributes to both; the overall number is not double-summed (C-15)', () => {
    const s = snapshot({ importance: imp, lus: [lu('lu', ['a', 'x'], retentionState(0.6, 3), masteryAt(2))], responses: [resp('a', true), resp('x', true)], trigger: assessment(['a', 'x'], ['lu']) });
    const [c1, c2] = s.chapters;
    assert.ok(c1 !== undefined && c2 !== undefined);
    assert.equal(c1.topics[0]?.components?.retention, c2.topics[0]?.components?.retention);
    assertClose(s.overall ?? Number.NaN, 0.6 * c1.readiness + 0.4 * c2.readiness);
  });

  it('topic removed by a syllabus change: excluded, ω renormalized, its history ignored without error (SYL-02)', () => {
    const before = snapshot({ importance: imp, responses: [resp('a', true), resp('b', true)], trigger: assessment(['a', 'b']) });
    const without = importanceOf([{ id: 'c1', importance: 60, topics: [['a', 1]] }, { id: 'c2', importance: 40, topics: [['x', 1]] }]);
    const after = snapshot({ importance: without, responses: [resp('a', true), resp('b', true)], trigger: { kind: 'syllabus_change' }, previous: before });
    assert.deepEqual(after.chapters[0]?.topics.map((t) => t.topicId), ['a']);
    assert.equal(after.chapters[0]?.topics[0]?.weight, 1);
    assert.ok(codes(after).includes('RDY_SYLLABUS_CHANGE'));
  });

  it('active chapter with no active topic → CATALOG_CHAPTER_WITHOUT_TOPICS before any value; no snapshot', () => {
    const broken: ImportanceResult = { ...imp, chapters: imp.chapters.map((c) => (c.id === 'c2' ? { ...c, topics: { ...c.topics, items: [] } } : c)) };
    assert.throws(
      () => computeReadinessSnapshot({ importance: broken, bank: [], lus: [], responses: [], trigger: { kind: 'syllabus_change' }, previous: null }, P),
      (e: unknown) => e instanceof InvalidCatalogError && e.code === 'CATALOG_CHAPTER_WITHOUT_TOPICS',
    );
  });
});

describe('D-04 §3.2 topic components', () => {
  const n = RP.fullEvidence;

  it('φ: Σ w·c / max(Σ w, N_FULL); a wrong answer never increases the credit', () => {
    assertClose(evidenceCredit([{ weight: 1, correct: true }], n), 1 / 3);
    assertClose(evidenceCredit([{ weight: 1, correct: true }, { weight: 1, correct: true }, { weight: 1, correct: true }, { weight: 1, correct: false }], n), 0.75);
    assert.equal(evidenceCredit([], n), 0);
    assert.ok(evidenceCredit([{ weight: 1, correct: true }, { weight: 1, correct: false }], n) <= evidenceCredit([{ weight: 1, correct: true }], n));
  });

  it('R: simple mean over LUs with retention evidence of D × min(1, C_cum / 3)', () => {
    const { components } = topicComponents([resp('t', true)], [lu('a', ['t'], retentionState(0.9, 6), masteryAt(1)), lu('b', ['t'], retentionState(0.6, 1), masteryAt(1))], P);
    assertClose(components.retention, (0.9 * 1 + 0.6 * (1 / 3)) / 2);
  });

  it('R: baseline-only topic uses Σ v·c / max(Σ v, 3) at half weight; LU evidence replaces it', () => {
    const baseline = [resp('t', true, { baseline: true }), resp('t', true, { baseline: true }), resp('t', false, { baseline: true })];
    assertClose(topicComponents(baseline, [], P).components.retention, 1 / 3);
    assertClose(topicComponents(baseline, [lu('a', ['t'], retentionState(0.8, 3), masteryAt(1))], P).components.retention, 0.8);
  });

  it('M: mean D-03 score over LUs with evidence; unassessed LUs never move it (logging cannot move readiness)', () => {
    const assessedLu = lu('a', ['t'], retentionState(0.9, 3), masteryAt(2), 4);
    const loggedOnly = lu('b', ['t'], retentionState(null), masteryAt(0, false), 4);
    const one = topicComponents([resp('t', true)], [assessedLu], P);
    const two = topicComponents([resp('t', true)], [assessedLu, loggedOnly], P);
    assert.equal(one.components.mastery, 0.5);
    assert.deepEqual(two.components, one.components);
    assert.deepEqual(two.evidenceLuIds, ['a']);
    assert.equal(topicComponents([resp('t', true)], [lu('c', ['t'], retentionState(0.9, 3), masteryAt(2), 2)], P).components.mastery, 1); // ℓ_avail = 2
  });

  it('A: last 10 responses, all levels and sources, repeats included, baseline at 0.5', () => {
    const old = Array.from({ length: 5 }, () => resp('t', false));
    const recent = Array.from({ length: 10 }, () => resp('t', true, { firstTime: false }));
    assert.equal(topicComponents([...old, ...recent], [], P).components.accuracy, 1);
    assertClose(topicComponents([resp('t', true, { baseline: true }), resp('t', true, { baseline: true })], [], P).components.accuracy, 1 / 3);
  });

  it('P: last 6 first-time official-PYQ responses only (invariant 7)', () => {
    const others = [resp('t', true, { level: 3, source: 'trusted', examEquivalent: true }), resp('t', true), pyq('t', true, { firstTime: false })];
    assert.equal(topicComponents(others, [], P).components.pyq, 0);
    const window = [pyq('t', false), ...Array.from({ length: 6 }, () => pyq('t', true))];
    assert.equal(topicComponents(window, [], P).components.pyq, 1);
  });

  it('X: last 6 first-time L3/L4 with D-03 weights (PYQ 1.0, exam-equivalent 0.8); ineligible sources excluded', () => {
    const ee = (correct: boolean): AssessedResponse => resp('t', correct, { level: 4, source: 'trusted', examEquivalent: true });
    assertClose(topicComponents([ee(true), ee(true), ee(true), ee(true)], [], P).components.examLevel, 1);
    assertClose(topicComponents([ee(true), ee(true), ee(true)], [], P).components.examLevel, 2.4 / 3);
    assert.equal(topicComponents([resp('t', true, { level: 3, source: 'practice' }), resp('t', true, { level: 4, source: 'trusted' })], [], P).components.examLevel, 0);
    assert.equal(topicComponents([pyq('t', true, { level: 4, baseline: true })], [], P).components.examLevel, 0); // D-03: baseline never toward L4
    assertClose(topicComponents([pyq('t', true, { baseline: true })], [], P).components.examLevel, 0.5 / 3);
  });

  it('a component with no evidence is 0, not missing', () => {
    const { components } = topicComponents([resp('t', true)], [], P);
    assert.deepEqual([components.retention, components.mastery, components.pyq, components.examLevel], [0, 0, 0, 0]);
  });
});

describe('D-04 §3.4 chapter aggregation and main weakness', () => {
  const t = (topicId: string, weight: number, quality: number, covered = true) => ({ topicId, weight, quality, covered, components: covered ? comps(quality, quality, quality, quality, quality) : null });

  it('0 ≤ Readiness_c ≤ Coverage_c ≤ 1; uncovered topics contribute 0; minimum and maximum', () => {
    const c = aggregateChapterReadiness([t('a', 0.5, 0.8), t('b', 0.5, 0, false)]);
    assertClose(c.readiness, 0.4);
    assertClose(c.coverage, 0.5);
    assert.deepEqual(aggregateChapterReadiness([t('a', 1, 0, false)]), { readiness: 0, coverage: 0, components: null, mainWeaknessTopicId: null });
    const max = aggregateChapterReadiness([t('a', 0.5, 1), t('b', 0.5, 1)]);
    assert.equal(max.readiness, 1);
    assert.equal(max.coverage, 1);
  });

  it('main weakness: argmax ω(1 − q); tie → lower q; then syllabus order', () => {
    assert.equal(aggregateChapterReadiness([t('a', 0.6, 0.9), t('b', 0.4, 0.5)]).mainWeaknessTopicId, 'b');
    assert.equal(aggregateChapterReadiness([t('a', 0.5, 0.5), t('b', 0.25, 0), t('c', 0.25, 1)]).mainWeaknessTopicId, 'b'); // 0.25 vs 0.25 → lower q
    assert.equal(aggregateChapterReadiness([t('a', 0.5, 0.5), t('b', 0.5, 0.5)]).mainWeaknessTopicId, 'a'); // full tie → syllabus order
    assert.equal(aggregateChapterReadiness([t('a', 0.5, 0, false), t('b', 0.5, 0.9)]).mainWeaknessTopicId, 'b'); // only covered topics
  });

  it('importance-weight changes move the overall number, and only through I_c', () => {
    const chapters = [{ readiness: 0.8, assessed: true }, { readiness: 0.2, assessed: true }];
    assertClose(aggregateOverallReadiness(chapters.map((c, i) => ({ ...c, importance: [0.5, 0.5][i] ?? 0 }))) ?? Number.NaN, 0.5);
    assertClose(aggregateOverallReadiness(chapters.map((c, i) => ({ ...c, importance: [0.9, 0.1][i] ?? 0 }))) ?? Number.NaN, 0.74);
    assert.equal(aggregateOverallReadiness([{ importance: 1, readiness: 0, assessed: false }]), null);
  });
});

describe('D-04 §3.6 update protocol and snapshots', () => {
  const imp = importanceOf([{ id: 'c1', importance: 50, topics: [['a', 1]] }, { id: 'c2', importance: 50, topics: [['b', 1]] }]);
  const base = (): ReadinessSnapshot => snapshot({ importance: imp, responses: [resp('a', true), resp('b', true)], trigger: { kind: 'syllabus_change' } });

  it('assessment: untouched chapters are bit-identical to the previous snapshot (invariant 3)', () => {
    const previous = base();
    const next = snapshot({ importance: imp, responses: [resp('a', true), resp('b', true), resp('a', true)], trigger: assessment(['a']), previous });
    assert.deepEqual(next.touchedChapterIds, ['c1']);
    assert.equal(next.chapters[1], previous.chapters[1]);
    assert.notDeepEqual(next.chapters[0], previous.chapters[0]);
    assert.ok(codes(next).includes('RDY_UPDATED_FROM_QUIZ') && codes(next).includes('RDY_CHAPTER_UP'));
  });

  it('touched chapters include topics of LUs whose state the attempt changed', () => {
    const luB = lu('lu', ['b'], retentionState(0.5, 1), masteryAt(1));
    const next = snapshot({ importance: imp, lus: [luB], responses: [resp('a', true), resp('b', true)], trigger: assessment(['a'], ['lu']), previous: base() });
    assert.deepEqual(next.touchedChapterIds, ['c1', 'c2']);
  });

  it('readiness never decays with time: no clock input; time-only fields of state change nothing (C-01)', () => {
    const at = (date: number): ReadinessSnapshot => {
      const state = { ...retentionState(0.7, 3), lastEvidenceOn: day(date) };
      return snapshot({ importance: imp, lus: [lu('lu', ['a'], state, { ...masteryAt(2), lastEventOn: day(date) })], responses: [resp('a', true)], trigger: assessment(['a'], ['lu']) });
    };
    assert.deepEqual(at(1), at(400));
  });

  it('identical inputs give identical snapshots (invariant 1)', () => {
    const input: ReadinessInput = { importance: imp, bank: fullBank(imp), lus: [], responses: [resp('a', true)], trigger: assessment(['a']), previous: null };
    assert.deepEqual(computeReadinessSnapshot(input, P), computeReadinessSnapshot(input, P));
  });

  it('first snapshot: untouched chapters without evidence are "not yet assessed"; evidence there without a snapshot is rejected', () => {
    const s = snapshot({ importance: imp, responses: [resp('a', true)], trigger: assessment(['a']) });
    assert.equal(s.chapters[1]?.assessed, false);
    assert.ok(s.reasons.some((r) => r.code === 'RDY_NOT_YET_ASSESSED' && r.subject === 'c2'));
    assert.throws(() => snapshot({ importance: imp, responses: [resp('a', true), resp('b', true)], trigger: assessment(['a']) }), InvalidInputError);
  });

  it('a syllabus structure change under an assessment trigger is rejected (use syllabus_change)', () => {
    const other = importanceOf([{ id: 'c1', importance: 50, topics: [['a', 1], ['z', 1]] }, { id: 'c2', importance: 50, topics: [['b', 1]] }]);
    assert.throws(() => snapshot({ importance: other, responses: [resp('a', true)], trigger: assessment(['a']), previous: base() }), InvalidInputError);
  });

  it('syllabus_change and model_version_change recompute every chapter', () => {
    const previous = base();
    const syllabus = snapshot({ importance: imp, responses: [resp('a', true), resp('b', false)], trigger: { kind: 'syllabus_change' }, previous });
    assert.deepEqual(syllabus.touchedChapterIds, ['c1', 'c2']);
    const model = computeReadinessSnapshot(
      { importance: imp, bank: fullBank(imp), lus: [], responses: [resp('a', true), resp('b', false)], trigger: { kind: 'model_version_change' }, previous },
      { ...P, version: 'test-next' },
    );
    assert.deepEqual(model.touchedChapterIds, ['c1', 'c2']);
    assert.ok(model.reasons.some((r) => r.code === 'RDY_MODEL_VERSION_RECOMPUTE' && r.subject === `${P.version}@${ENGINE_VERSION}→test-next@${ENGINE_VERSION}`));
    assert.ok(model.chapters.every((c) => c.parameterSetVersion === 'test-next'));
  });

  it('decision D: new importance is used at the next assessment with RDY_IMPORTANCE_UPDATED; untouched values stay', () => {
    const previous = base();
    const reweighted = importanceOf([{ id: 'c1', importance: 80, topics: [['a', 1]] }, { id: 'c2', importance: 20, topics: [['b', 1]] }]);
    const next = snapshot({ importance: reweighted, responses: [resp('a', true), resp('b', true), resp('a', true)], trigger: assessment(['a']), previous });
    assert.equal(next.chapters[1], previous.chapters[1]);
    assert.deepEqual(next.importanceUsed.map((x) => x.importance), [0.8, 0.2]);
    assertClose(next.overall ?? Number.NaN, 0.8 * (next.chapters[0]?.readiness ?? 0) + 0.2 * (previous.chapters[1]?.readiness ?? 0));
    assert.ok(next.reasons.some((r) => r.code === 'RDY_IMPORTANCE_UPDATED' && r.subject === 'c1'));
    assert.ok(next.reasons.some((r) => r.code === 'RDY_IMPORTANCE_UPDATED' && r.subject === 'c2'));
  });

  it('decision D: changed bank availability of a touched topic carries RDY_BANK_AVAILABILITY_CHANGED', () => {
    const previous = snapshot({ importance: imp, bank: fullBank(imp, { a: { hasOfficialPyqs: false } }), responses: [resp('a', true), resp('b', true)], trigger: { kind: 'syllabus_change' } });
    const next = snapshot({ importance: imp, responses: [resp('a', true), resp('b', true), resp('a', true)], trigger: assessment(['a']), previous });
    assert.ok(next.reasons.some((r) => r.code === 'RDY_BANK_AVAILABILITY_CHANGED' && r.subject === 'a'));
    assert.ok(previous.reasons.some((r) => r.code === 'RDY_PYQ_UNAVAILABLE' && r.subject === 'a'));
  });

  it('invariant 4 explanation requirement: an LU\'s first evidence lowering R/M carries RDY_NEW_LU_ASSESSED', () => {
    const strong = lu('old', ['a'], retentionState(1, 6), masteryAt(4));
    const previous = snapshot({ importance: imp, lus: [strong], responses: [resp('a', true), resp('b', true)], trigger: { kind: 'syllabus_change' } });
    const newcomer = lu('new', ['a'], retentionState(1, 1), masteryAt(1));
    const next = snapshot({ importance: imp, lus: [strong, newcomer], responses: [resp('a', true), resp('b', true), resp('a', true)], trigger: assessment(['a'], ['new']), previous });
    assert.ok((next.chapters[0]?.topics[0]?.components?.retention ?? 1) < (previous.chapters[0]?.topics[0]?.components?.retention ?? 0));
    assert.ok(next.reasons.some((r) => r.code === 'RDY_NEW_LU_ASSESSED' && r.subject === 'new'));
  });
});

describe('D-04 Q-27: correctness does not move every displayed metric monotonically (documented cases)', () => {
  const ee = (correct: boolean): AssessedResponse => resp('t', correct, { level: 4, source: 'trusted', examEquivalent: true });

  it('(1) X weights: a correct exam-equivalent answer can lower X — [✓1.0, ✗1.0×5] 1/6 → +✓0.8 → 0.8/5.8', () => {
    const before = [pyq('t', true), ...Array.from({ length: 5 }, () => pyq('t', false))];
    const x0 = topicComponents(before, [], P).components.examLevel;
    const x1 = topicComponents([...before, ee(true)], [], P).components.examLevel;
    assertClose(x0, 1 / 6);
    assertClose(x1, 0.8 / 5.8);
    assert.ok(x1 < x0);
  });

  it('(1) X weights: a wrong exam-equivalent answer can raise X — [✗1.0, ✓1.0, ✗1.0×4] 1/6 → +✗0.8 → 1/5.8', () => {
    const before = [pyq('t', false), pyq('t', true), ...Array.from({ length: 4 }, () => pyq('t', false))];
    const x0 = topicComponents(before, [], P).components.examLevel;
    const x1 = topicComponents([...before, ee(false)], [], P).components.examLevel;
    assertClose(x0, 1 / 6);
    assertClose(x1, 1 / 5.8);
    assert.ok(x1 > x0);
  });

  it('(2) chapter component averages follow the covered set: covering a topic lowers Quiz accuracy while readiness rises', () => {
    const t = (topicId: string, covered: boolean, value: number) => ({ topicId, weight: 0.5, covered, quality: value, components: covered ? comps(value, value, value, value, value) : null });
    const before = aggregateChapterReadiness([t('a', true, 1), t('b', false, 0)]);
    const after = aggregateChapterReadiness([t('a', true, 1), t('b', true, 1 / 3)]);
    assertClose(before.components?.accuracy ?? Number.NaN, 1);
    assertClose(after.components?.accuracy ?? Number.NaN, (0.5 * 1 + 0.5 / 3) / 1);
    assertClose(before.readiness, 0.5);
    assertClose(after.readiness, 0.5 + 0.5 / 3);
  });

  it('(3) all wrong on a newly covered topic whose LU carries evidence from another topic: q_b > 0, readiness rises (exact formula)', () => {
    const imp = importanceOf([{ id: 'c', importance: 1, topics: [['a', 1], ['b', 1]] }]);
    // The LU spans a and b; D = 1, C_cum = 3, level 2 of 4 (M = 0.5). A wrong first answer on b → D = 0.6.
    const before = snapshot({ importance: imp, lus: [lu('lu', ['a', 'b'], retentionState(1, 3), masteryAt(2))], responses: [resp('a', true)], trigger: assessment(['a'], ['lu']) });
    const after = snapshot({
      importance: imp,
      lus: [lu('lu', ['a', 'b'], retentionState(0.6, 3, 4), masteryAt(2))],
      responses: [resp('a', true), resp('b', false)],
      trigger: assessment(['b'], ['lu']),
      previous: before,
    });
    const w = readinessComponentWeights(FULL_BANK, RP);
    // q = w_R·R + w_M·M + w_P·P + w_X·X + w_A·A, with A_a = 1/3 (one correct answer) and A_b = 0.
    const qaBefore = w.retention * 1 + w.mastery * 0.5 + w.accuracy * (1 / 3);
    const qaAfter = w.retention * 0.6 + w.mastery * 0.5 + w.accuracy * (1 / 3);
    const qb = w.retention * 0.6 + w.mastery * 0.5;
    assertClose(before.chapters[0]?.readiness ?? Number.NaN, 0.5 * qaBefore);
    assertClose(after.chapters[0]?.topics[1]?.quality ?? Number.NaN, qb);
    assertClose(after.chapters[0]?.readiness ?? Number.NaN, 0.5 * qaAfter + 0.5 * qb);
    assert.ok((after.chapters[0]?.readiness ?? 0) > (before.chapters[0]?.readiness ?? 1)); // every answer was wrong
  });

  it('(4) coverage measures evidence availability: an incorrect attempt raises it', () => {
    const imp = importanceOf([{ id: 'c', importance: 1, topics: [['a', 1], ['b', 1]] }]);
    const before = snapshot({ importance: imp, responses: [resp('a', true)], trigger: assessment(['a']) });
    const after = snapshot({ importance: imp, responses: [resp('a', true), resp('b', false)], trigger: assessment(['b']), previous: before });
    assertClose(before.chapters[0]?.coverage ?? Number.NaN, 0.5);
    assertClose(after.chapters[0]?.coverage ?? Number.NaN, 1);
  });
});

describe('D-04 invalid inputs', () => {
  const imp = importanceOf([{ id: 'c1', importance: 1, topics: [['a', 1]] }]);
  const ok = (): ReadinessInput => ({ importance: imp, bank: fullBank(imp), lus: [], responses: [], trigger: { kind: 'syllabus_change' }, previous: null });
  const cases: Array<[string, () => unknown]> = [
    ['no chapters', () => computeReadinessSnapshot({ ...ok(), importance: { ...imp, chapters: [] } }, P)],
    ['I_c not summing to 1', () => computeReadinessSnapshot({ ...ok(), importance: { ...imp, chapters: imp.chapters.map((c) => ({ ...c, weight: 0.5 })) } }, P)],
    ['missing bank availability', () => computeReadinessSnapshot({ ...ok(), bank: [] }, P)],
    ['bank for an unknown topic', () => computeReadinessSnapshot({ ...ok(), bank: [...fullBank(imp), { topicId: 'zz', ...FULL_BANK }] }, P)],
    ['official PYQs without exam-level questions', () => computeReadinessSnapshot({ ...ok(), bank: [{ topicId: 'a', hasOfficialPyqs: true, hasExamLevelQuestions: false }] }, P)],
    ['duplicate LU id', () => computeReadinessSnapshot({ ...ok(), lus: [lu('x', ['a'], retentionState(null), masteryAt(0, false)), lu('x', ['a'], retentionState(null), masteryAt(0, false))] }, P)],
    ['invalid LU retention state', () => computeReadinessSnapshot({ ...ok(), lus: [lu('x', ['a'], { ...retentionState(0.5, 1), halfLifeDays: 0 }, masteryAt(1))] }, P)],
    ['changed LU that does not exist', () => computeReadinessSnapshot({ ...ok(), trigger: assessment(['a'], ['ghost']) }, P)],
    ['response mapped to no topic', () => computeReadinessSnapshot({ ...ok(), responses: [{ ...resp('a', true), topicIds: [] }] }, P)],
    ['official PYQ below L3', () => computeReadinessSnapshot({ ...ok(), responses: [resp('a', true, { source: 'official_pyq', level: 2 })] }, P)],
  ];
  for (const [name, fn] of cases) {
    it(`rejects: ${name}`, () => {
      assert.throws(fn, InvalidInputError);
    });
  }
});
