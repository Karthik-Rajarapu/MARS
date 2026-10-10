/**
 * D-04 §12 invariants as property tests over random histories (fixed seed, D-22).
 * Each history drives the real pipeline: D-05 importance → per-attempt D-01 retention and D-03 mastery
 * updates → a D-04 snapshot chained to the previous one.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import { computeImportance, type ImportanceResult, type OfficialFigure } from '../src/importance/importance.ts';
import { applyMasteryEvidence, createMasteryState, type MasteryResponse, type MasteryState } from '../src/mastery/mastery.ts';
import { applyRetentionEvidence, createRetentionState, type RetentionState } from '../src/retention/retention.ts';
import {
  computeReadinessSnapshot,
  type AssessedResponse,
  type ReadinessLu,
  type ReadinessSnapshot,
  type TopicBankAvailability,
} from '../src/readiness/readiness.ts';
import { addDays, parseLocalDate } from '../src/time/local-date.ts';
import { ANCHOR, PROPERTY_SEED } from './support.ts';

const TOL = 1e-9;
const OLD = parseLocalDate('2000-01-01');

type Mode = 'mixed' | 'allCorrect' | 'allWrong';

interface Spec {
  readonly topicCounts: number[];
  readonly chapterMarks: number[];
  readonly topicMarks: number[];
  readonly bank: Array<{ exam: boolean; official: boolean }>;
  readonly luTopics: number[][];
  readonly attempts: Array<{
    gap: number;
    mode: Mode;
    answers: Array<{ lu: number; topicPick: number; level: 1 | 2 | 3 | 4; kind: 'pyq' | 'ee' | 'trusted' | 'practice'; correct: boolean; firstTime: boolean }>;
  }>;
  readonly allowExamEquivalent: boolean;
}

const specArb: fc.Arbitrary<Spec> = fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 3 }).chain((topicCounts) => {
  const nTopics = topicCounts.reduce((a, b) => a + b, 0);
  return fc.integer({ min: 1, max: 4 }).chain((nLus) =>
    fc.record({
      topicCounts: fc.constant(topicCounts),
      chapterMarks: fc.array(fc.integer({ min: 1, max: 9 }), { minLength: topicCounts.length, maxLength: topicCounts.length }),
      topicMarks: fc.array(fc.integer({ min: 1, max: 9 }), { minLength: nTopics, maxLength: nTopics }),
      bank: fc.array(
        fc.record({ exam: fc.boolean(), official: fc.boolean() }).map((b) => ({ exam: b.exam, official: b.exam && b.official })),
        { minLength: nTopics, maxLength: nTopics },
      ),
      luTopics: fc.array(fc.uniqueArray(fc.integer({ min: 0, max: nTopics - 1 }), { minLength: 1, maxLength: 2 }), { minLength: nLus, maxLength: nLus }),
      attempts: fc.array(
        fc.record({
          gap: fc.integer({ min: 1, max: 6 }),
          mode: fc.constantFrom<Mode>('mixed', 'mixed', 'allCorrect', 'allWrong'),
          answers: fc.array(
            fc.record({
              lu: fc.integer({ min: 0, max: nLus - 1 }),
              topicPick: fc.integer({ min: 0, max: 1 }),
              level: fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4),
              kind: fc.constantFrom<'pyq' | 'ee' | 'trusted' | 'practice'>('pyq', 'ee', 'trusted', 'practice'),
              correct: fc.boolean(),
              firstTime: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
            }),
            { minLength: 1, maxLength: 5 },
          ),
        }),
        { minLength: 1, maxLength: 10 },
      ),
      allowExamEquivalent: fc.boolean(),
    }),
  );
});

const marks = (m: number): OfficialFigure => ({ marks: { min: m, max: m }, questionCount: null, percent: null });

interface Step {
  readonly snapshot: ReadinessSnapshot;
  readonly previous: ReadinessSnapshot | null;
  readonly mode: Mode;
  readonly usedExamEquivalent: boolean;
  readonly newLuEvidence: boolean;
  readonly touchedTopics: ReadonlySet<string>;
}

interface Built {
  readonly importance: ImportanceResult;
  readonly bank: TopicBankAvailability[];
  readonly steps: Step[];
  /** Every response in order, as passed to readiness (for the independent A/P oracle). */
  readonly history: readonly AssessedResponse[];
}

function build(spec: Spec): Built {
  let next = 0;
  const topicIds: string[] = [];
  const importance = computeImportance(
    {
      chapters: spec.topicCounts.map((count, c) => ({
        id: `c${c}`,
        firstAppearedOn: OLD,
        officialFigure: marks(spec.chapterMarks[c] ?? 1),
        topics: Array.from({ length: count }, () => {
          const i = next++;
          topicIds.push(`t${i}`);
          return { id: `t${i}`, firstAppearedOn: OLD, officialFigure: marks(spec.topicMarks[i] ?? 1) };
        }),
      })),
      sections: [],
      papers: [],
    },
    P,
  );
  const bankOf = (t: number) => spec.bank[t] ?? { exam: false, official: false };
  const bank: TopicBankAvailability[] = topicIds.map((id, i) => ({ topicId: id, hasOfficialPyqs: bankOf(i).official, hasExamLevelQuestions: bankOf(i).exam }));

  const lus = spec.luTopics.map((topics, i) => ({
    id: `lu${i}`,
    topicIndexes: topics,
    retention: createRetentionState(ANCHOR, P) as RetentionState,
    mastery: createMasteryState() as MasteryState,
  }));
  const history: AssessedResponse[] = [];
  const steps: Step[] = [];
  let previous: ReadinessSnapshot | null = null;
  let on = ANCHOR;

  for (const attempt of spec.attempts) {
    on = addDays(on, attempt.gap);
    const answered: Array<{ luIndex: number; topicIndex: number; response: AssessedResponse }> = [];
    let usedExamEquivalent = false;
    for (const a of attempt.answers) {
      const luSpec = lus[a.lu];
      if (luSpec === undefined) continue;
      const topicIndex = luSpec.topicIndexes[a.topicPick % luSpec.topicIndexes.length] ?? 0;
      const b = bankOf(topicIndex);
      // Responses consistent with the bank: exam levels only where they exist, official PYQs only where published.
      const level = b.exam ? a.level : a.level >= 3 ? 2 : a.level;
      let source: AssessedResponse['source'] = 'trusted';
      let examEquivalent = false;
      if (level >= 3) {
        if (a.kind === 'pyq' && b.official) source = 'official_pyq';
        else if (a.kind === 'ee' && spec.allowExamEquivalent) examEquivalent = true;
        else if (a.kind === 'practice') source = 'practice';
      } else if (a.kind === 'practice') {
        source = 'practice';
      }
      usedExamEquivalent ||= examEquivalent;
      const correct = attempt.mode === 'mixed' ? a.correct : attempt.mode === 'allCorrect';
      const response: AssessedResponse = { topicIds: [topicIds[topicIndex] ?? 't0'], correct, level, source, examEquivalent, firstTime: a.firstTime, baseline: false };
      answered.push({ luIndex: a.lu, topicIndex, response });
    }

    // Apply each LU's slice of the attempt through D-01 and D-03.
    const changed: string[] = [];
    let newLuEvidence = false;
    for (const [i, luSpec] of lus.entries()) {
      const mine = answered.filter((x) => x.luIndex === i);
      if (mine.length === 0) continue;
      if (luSpec.retention.cumulativeWeight === 0 && luSpec.mastery.lastEventOn === null) newLuEvidence = true;
      const r = applyRetentionEvidence(
        {
          state: luSpec.retention,
          status: 'active',
          attemptKind: 'primary_recommended',
          responses: mine.map((x) => ({ correct: x.response.correct, difficulty: null, mappedLuCount: 1 })),
          assessedOn: on,
          scheduledIntervalDays: attempt.gap,
        },
        P,
      );
      const masteryResponses: MasteryResponse[] = mine.map((x) => ({
        level: x.response.level,
        correct: x.response.correct,
        source: x.response.source,
        examEquivalent: x.response.examEquivalent,
        mappedLuCount: 1,
        firstTime: x.response.firstTime,
      }));
      const m = applyMasteryEvidence(
        {
          state: luSpec.mastery,
          status: 'active',
          attemptKind: 'primary_recommended',
          responses: masteryResponses,
          assessedOn: on,
          anchorOn: ANCHOR,
          retentionBefore: luSpec.retention.demonstratedRetention,
          retentionAfter: r.state.demonstratedRetention,
        },
        P,
      );
      luSpec.retention = r.state;
      luSpec.mastery = m.state;
      changed.push(luSpec.id);
    }
    history.push(...answered.map((x) => x.response));

    const readinessLus: ReadinessLu[] = lus.map((l) => ({
      id: l.id,
      topicIds: l.topicIndexes.map((t) => topicIds[t] ?? 't0'),
      retention: l.retention,
      mastery: l.mastery,
      highestAvailableLevel: 4,
    }));
    const touchedTopics = new Set(answered.map((x) => topicIds[x.topicIndex] ?? 't0'));
    const snapshot = computeReadinessSnapshot(
      {
        importance,
        bank,
        lus: readinessLus,
        responses: [...history],
        trigger: { kind: 'assessment', answeredTopicIds: [...touchedTopics], changedLuIds: changed },
        previous,
      },
      P,
    );
    steps.push({ snapshot, previous, mode: attempt.mode, usedExamEquivalent, newLuEvidence, touchedTopics });
    previous = snapshot;
  }
  return { importance, bank, steps, history };
}

const RUNS = { seed: PROPERTY_SEED, numRuns: 200 };

function forEachStep(check: (step: Step, built: Built) => void): void {
  fc.assert(
    fc.property(specArb, (spec) => {
      const built = build(spec);
      for (const step of built.steps) check(step, built);
    }),
    RUNS,
  );
}

const inUnit = (v: number): boolean => v >= -TOL && v <= 1 + TOL;

describe('D-04 §12 invariants (property-based, real D-01/D-03/D-05 pipeline)', () => {
  it('§4 & 5: every value in [0, 1]; 0 ≤ Readiness_c ≤ Coverage_c ≤ 1; Σ component weights = 1', () => {
    forEachStep(({ snapshot }) => {
      if (snapshot.overall !== null) assert.ok(inUnit(snapshot.overall));
      for (const c of snapshot.chapters) {
        assert.ok(c.readiness >= -TOL && c.readiness <= c.coverage + TOL && c.coverage <= 1 + TOL);
        if (c.components !== null) for (const v of Object.values(c.components)) assert.ok(inUnit(v));
        for (const t of c.topics) {
          assert.ok(inUnit(t.quality));
          assert.ok(Math.abs(Object.values(t.componentWeights).reduce((a, b) => a + b, 0) - 1) <= TOL);
          if (t.components !== null) for (const v of Object.values(t.components)) assert.ok(inUnit(v));
          if (!t.covered) assert.equal(t.quality, 0); // invariant 8
        }
      }
    });
  });

  it('independent oracle: Readiness_c = Σ ω·q / Σ ω, Coverage_c, and overall = Σ I_c · Readiness_c', () => {
    forEachStep(({ snapshot }, { importance }) => {
      snapshot.chapters.forEach((c, i) => {
        const omega = c.topics.reduce((a, t) => a + t.weight, 0);
        assert.ok(Math.abs(c.readiness - c.topics.reduce((a, t) => a + t.weight * t.quality, 0) / omega) <= TOL);
        assert.ok(Math.abs(c.coverage - c.topics.filter((t) => t.covered).reduce((a, t) => a + t.weight, 0) / omega) <= TOL);
        assert.equal(c.chapterId, importance.chapters[i]?.id);
      });
      const expected = snapshot.chapters.some((c) => c.assessed)
        ? snapshot.chapters.reduce((a, c, i) => a + (importance.chapters[i]?.weight ?? Number.NaN) * c.readiness, 0)
        : null;
      if (expected === null) assert.equal(snapshot.overall, null);
      else assert.ok(Math.abs((snapshot.overall ?? Number.NaN) - expected) <= TOL);
    });
  });

  it('independent oracle: A_t (last 10, all responses) and P_t (last 6 first-time official PYQs only, invariant 7)', () => {
    fc.assert(
      fc.property(specArb, (spec) => {
        const built = build(spec);
        const last = built.steps.at(-1);
        if (last === undefined) return;
        for (const chapter of last.snapshot.chapters) {
          for (const t of chapter.topics) {
            if (t.components === null) continue;
            const rs = built.history.filter((r) => r.topicIds.includes(t.topicId));
            const lastTen = rs.slice(-10);
            const a = lastTen.filter((r) => r.correct).length / Math.max(lastTen.length, 3);
            const pyqs = rs.filter((r) => r.firstTime && r.source === 'official_pyq').slice(-6);
            const p = pyqs.filter((r) => r.correct).length / Math.max(pyqs.length, 3);
            assert.ok(Math.abs(t.components.accuracy - a) <= TOL);
            assert.ok(Math.abs(t.components.pyq - p) <= TOL);
          }
        }
      }),
      { seed: PROPERTY_SEED, numRuns: 100 },
    );
  });

  it('3: an assessment snapshot changes only touched chapters; untouched entries are identical to the previous', () => {
    forEachStep(({ snapshot, previous }) => {
      if (previous === null) return;
      snapshot.chapters.forEach((c, i) => {
        if (!snapshot.touchedChapterIds.includes(c.chapterId)) assert.equal(c, previous.chapters[i]);
      });
    });
  });

  it('6: coverage never decreases under assessment snapshots', () => {
    forEachStep(({ snapshot, previous }) => {
      if (previous === null) return;
      snapshot.chapters.forEach((c, i) => assert.ok(c.coverage >= (previous.chapters[i]?.coverage ?? 0) - TOL));
    });
  });

  it('Q-27: correctness moves readiness monotonically only where the formulas imply it (equal weights, no LU first evidence, no newly covered topic on all-wrong)', () => {
    forEachStep(({ snapshot, previous, mode, usedExamEquivalent, newLuEvidence }) => {
      if (previous === null || mode === 'mixed' || usedExamEquivalent || newLuEvidence) return;
      // A newly covered topic inherits R/M from LU evidence earned elsewhere (documented counterexample).
      const newlyCovered = snapshot.chapters.some((c, i) => c.topics.some((t, j) => t.covered && previous.chapters[i]?.topics[j]?.covered === false));
      if (mode === 'allWrong' && newlyCovered) return;
      snapshot.chapters.forEach((c, i) => {
        const before = previous.chapters[i]?.readiness ?? 0;
        if (mode === 'allCorrect') assert.ok(c.readiness >= before - TOL, `${c.chapterId}: ${before} → ${c.readiness}`);
        else assert.ok(c.readiness <= before + TOL, `${c.chapterId}: ${before} → ${c.readiness}`);
      });
      if (previous.overall !== null && snapshot.overall !== null) {
        if (mode === 'allCorrect') assert.ok(snapshot.overall >= previous.overall - TOL);
        else assert.ok(snapshot.overall <= previous.overall + TOL);
      }
    });
  });

  it('invariant 4 explanation requirement: when an all-correct attempt lowers a topic R/M average, RDY_NEW_LU_ASSESSED is present', () => {
    forEachStep(({ snapshot, previous, mode, usedExamEquivalent }) => {
      if (previous === null || mode !== 'allCorrect' || usedExamEquivalent) return;
      snapshot.chapters.forEach((c, i) => {
        c.topics.forEach((t, j) => {
          const before = previous.chapters[i]?.topics[j]?.components;
          if (before == null || t.components === null) return;
          if (t.components.retention < before.retention - TOL || t.components.mastery < before.mastery - TOL) {
            assert.ok(snapshot.reasons.some((r) => r.code === 'RDY_NEW_LU_ASSESSED'), `${t.topicId} lowered without RDY_NEW_LU_ASSESSED`);
          }
        });
      });
    });
  });

  it('1: identical inputs give identical snapshots', () => {
    fc.assert(
      fc.property(specArb, (spec) => {
        assert.deepEqual(build(spec).steps.map((s) => s.snapshot), build(spec).steps.map((s) => s.snapshot));
      }),
      { seed: PROPERTY_SEED, numRuns: 100 },
    );
  });

  it('non-vacuity guard: seeded histories exercise every case the properties depend on', () => {
    const seen = new Set<string>();
    for (const spec of fc.sample(specArb, { seed: PROPERTY_SEED, numRuns: RUNS.numRuns })) {
      const built = build(spec);
      for (const s of built.steps) {
        if (s.previous !== null && s.snapshot.touchedChapterIds.length < s.snapshot.chapters.length) seen.add('untouched-chapters');
        if (s.previous !== null && s.mode === 'allCorrect' && !s.usedExamEquivalent && !s.newLuEvidence) seen.add('invariant-4-correct');
        const prev = s.previous;
        const newlyCovered = prev !== null && s.snapshot.chapters.some((c, i) => c.topics.some((t, j) => t.covered && prev.chapters[i]?.topics[j]?.covered === false));
        if (prev !== null && s.mode === 'allWrong' && !s.usedExamEquivalent && !s.newLuEvidence && !newlyCovered) seen.add('invariant-4-wrong');
        if (prev !== null && s.mode === 'allWrong' && newlyCovered) seen.add('wrong-newly-covered');
        if (s.previous !== null && s.snapshot.chapters.some((c, i) => c.readiness > (s.previous?.chapters[i]?.readiness ?? 1))) seen.add('readiness-rose');
        if (s.previous !== null && s.snapshot.chapters.some((c, i) => c.readiness < (s.previous?.chapters[i]?.readiness ?? 0))) seen.add('readiness-fell');
        for (const r of s.snapshot.reasons) seen.add(r.code);
        for (const c of s.snapshot.chapters) {
          if (c.coverage > 0 && c.coverage < 1) seen.add('partial-coverage');
          for (const t of c.topics) {
            if (t.components !== null && t.components.pyq > 0) seen.add('pyq-evidence');
            if (t.components !== null && t.components.examLevel > 0) seen.add('exam-level-evidence');
            if (t.components !== null && t.components.mastery > 0) seen.add('mastery-evidence');
          }
        }
      }
    }
    for (const expected of [
      'untouched-chapters',
      'invariant-4-correct',
      'invariant-4-wrong',
      'wrong-newly-covered',
      'readiness-rose',
      'readiness-fell',
      'partial-coverage',
      'pyq-evidence',
      'exam-level-evidence',
      'mastery-evidence',
      'RDY_NEW_LU_ASSESSED',
      'RDY_COVERAGE_GAINED',
      'RDY_MAIN_WEAKNESS',
      'RDY_PYQ_UNAVAILABLE',
      'RDY_EXAM_LEVEL_UNAVAILABLE',
      'RDY_NOT_YET_ASSESSED',
      'RDY_CHAPTER_UP',
      'RDY_CHAPTER_DOWN',
    ]) {
      assert.ok(seen.has(expected), `never generated: ${expected}`);
    }
  });
});
