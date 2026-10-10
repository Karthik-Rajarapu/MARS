/** D-03 §12 invariants as property tests over random event sequences (fixed seed, D-22). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import type { AttemptKind } from '../src/retention/retention.ts';
import {
  applyMasteryEvidence,
  createMasteryState,
  levelWindowStats,
  masteryEvidenceWeight,
  masteryScore,
  validateMasteryState,
  type MasteryEvidenceInput,
  type MasteryLevel,
  type MasteryResponse,
  type MasteryState,
  type MasteryStatus,
  type MasteryUpdate,
  type QuestionLevel,
} from '../src/mastery/mastery.ts';
import { addDays, daysBetween } from '../src/time/local-date.ts';
import { ANCHOR, PROPERTY_SEED } from './support.ts';

const M = P.mastery;
const RUNS = { seed: PROPERTY_SEED, numRuns: 400 };

const levelArb: fc.Arbitrary<QuestionLevel> = fc.constantFrom(1, 2, 3, 4);

/** Valid responses only: official PYQs at L3/L4, exam-equivalent only on trusted questions. */
const responseArb: fc.Arbitrary<MasteryResponse> = levelArb.chain((level) =>
  fc
    .record({
      correct: fc.boolean(),
      source: level >= 3 ? fc.constantFrom('official_pyq' as const, 'trusted' as const, 'practice' as const) : fc.constantFrom('trusted' as const, 'practice' as const),
      examEquivalentIfTrusted: fc.boolean(),
      mappedLuCount: fc.integer({ min: 1, max: 3 }),
      firstTime: fc.boolean(), // re-biased toward first-time responses below
    })
    .map(({ correct, source, examEquivalentIfTrusted, mappedLuCount, firstTime }) => ({
      level,
      correct,
      source,
      examEquivalent: source === 'trusted' && examEquivalentIfTrusted,
      mappedLuCount,
      firstTime,
    })),
);

const firstTimeBiasedResponseArb: fc.Arbitrary<MasteryResponse> = fc.oneof(
  { weight: 4, arbitrary: responseArb.map((x) => ({ ...x, firstTime: true })) },
  { weight: 1, arbitrary: responseArb.map((x) => ({ ...x, firstTime: false })) },
);

const kindArb: fc.Arbitrary<AttemptKind> = fc.oneof(
  { weight: 8, arbitrary: fc.constantFrom<AttemptKind>('primary_recommended', 'primary_topic_focus', 'extension', 'retry', 'debt_clearing', 'post_log', 'gdl') },
  { weight: 1, arbitrary: fc.constant<AttemptKind>('baseline') },
  { weight: 1, arbitrary: fc.constant<AttemptKind>('manual_revision') },
);

interface EventSpec {
  readonly gap: number;
  readonly kind: AttemptKind;
  readonly status: MasteryStatus;
  readonly responses: MasteryResponse[];
  readonly retentionDraw: number;
  readonly correctBias: boolean;
}

const eventArb: fc.Arbitrary<EventSpec> = fc.record({
  gap: fc.integer({ min: 0, max: 9 }),
  kind: kindArb,
  status: fc.oneof({ weight: 8, arbitrary: fc.constant<MasteryStatus>('active') }, { weight: 1, arbitrary: fc.constantFrom<MasteryStatus>('exited', 'inactive') }),
  responses: fc.array(firstTimeBiasedResponseArb, { minLength: 1, maxLength: 8 }),
  retentionDraw: fc.double({ min: 0, max: 1, noNaN: true }),
  correctBias: fc.boolean(),
});

/**
 * Climbing events are built relative to the LU's current target level at run time, so that
 * sequences actually reach L3/L4, exit after Day 21, and regress (uniform random events rarely do).
 */
interface ClimbSpec {
  readonly gap: number;
  readonly offset: -1 | 0 | 1; // level relative to the target level
  readonly correct: number;
  readonly wrong: number;
  readonly examEquivalent: boolean;
  readonly retention: number;
  readonly kind: AttemptKind;
}

const climbArb: fc.Arbitrary<ClimbSpec> = fc.record({
  gap: fc.oneof({ weight: 3, arbitrary: fc.integer({ min: 1, max: 2 }) }, { weight: 1, arbitrary: fc.integer({ min: 3, max: 9 }) }),
  offset: fc.oneof({ weight: 6, arbitrary: fc.constant<0>(0) }, { weight: 1, arbitrary: fc.constantFrom<-1 | 1>(-1, 1) }),
  correct: fc.integer({ min: 0, max: 4 }),
  wrong: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: 6 }) }),
  examEquivalent: fc.boolean(),
  retention: fc.oneof({ weight: 5, arbitrary: fc.double({ min: 0.7, max: 1, noNaN: true }) }, { weight: 1, arbitrary: fc.double({ min: 0, max: 0.7, noNaN: true }) }),
  kind: fc.oneof({ weight: 9, arbitrary: fc.constant<AttemptKind>('primary_recommended') }, { weight: 1, arbitrary: fc.constant<AttemptKind>('baseline') }),
});

type AnySpec = { readonly random: EventSpec } | { readonly climb: ClimbSpec };

const sequenceArb: fc.Arbitrary<AnySpec[]> = fc.oneof(
  fc.array(eventArb.map((random) => ({ random })), { minLength: 1, maxLength: 30 }),
  fc.array(climbArb.map((climb) => ({ climb })), { minLength: 1, maxLength: 40 }),
);

function clampLevel(n: number): QuestionLevel {
  return n <= 1 ? 1 : n >= 4 ? 4 : n === 2 ? 2 : 3;
}

function realize(spec: AnySpec, state: MasteryState): EventSpec {
  if ('random' in spec) return spec.random;
  const c = spec.climb;
  const level = clampLevel(Math.min(state.level + 1, 4) + c.offset);
  const make = (correct: boolean): MasteryResponse => ({
    level,
    correct,
    source: level >= 3 && !c.examEquivalent ? 'official_pyq' : 'trusted',
    examEquivalent: level >= 3 && c.examEquivalent,
    mappedLuCount: 1,
    firstTime: true,
  });
  const responses = [...Array.from({ length: c.correct }, () => make(true)), ...Array.from({ length: c.wrong }, () => make(false))];
  return {
    gap: c.gap,
    kind: c.kind,
    status: 'active',
    responses: responses.length > 0 ? responses : [make(false)],
    retentionDraw: c.retention,
    correctBias: false,
  };
}

interface Step {
  readonly input: MasteryEvidenceInput;
  readonly update: MasteryUpdate;
}

/**
 * Runs a sequence. D follows D-01's rules for the generated responses: baseline leaves D
 * unchanged, an all-correct event never lowers D, an all-incorrect event never raises it
 * (D-01 invariant 3), and D never returns to undefined.
 */
function run(specs: readonly AnySpec[]): Step[] {
  let state: MasteryState = createMasteryState();
  let d: number | null = null;
  let on = ANCHOR;
  const steps: Step[] = [];
  for (const spec of specs) {
    const e = realize(spec, state);
    on = addDays(on, e.gap);
    const responses = e.correctBias ? e.responses.map((x) => ({ ...x, correct: true })) : e.responses;
    let next: number | null = d;
    if (e.kind !== 'baseline') {
      next = e.retentionDraw;
      if (d !== null && responses.every((x) => x.correct)) next = Math.max(d, next);
      if (d !== null && responses.every((x) => !x.correct)) next = Math.min(d, next);
    }
    const input: MasteryEvidenceInput = {
      state,
      status: e.status,
      attemptKind: e.kind,
      responses,
      assessedOn: on,
      anchorOn: ANCHOR,
      retentionBefore: d,
      retentionAfter: next,
    };
    const update = applyMasteryEvidence(input, P);
    steps.push({ input, update });
    state = update.state;
    d = next;
  }
  return steps;
}

function forEachStep(check: (s: Step) => void): void {
  fc.assert(
    fc.property(sequenceArb, (events) => {
      for (const s of run(events)) check(s);
    }),
    RUNS,
  );
}

function codes(u: MasteryUpdate): string[] {
  return u.reasons.map((x) => x.code);
}

/** Levels at which this event added a counted (first-time, eligible) response of the given correctness. */
function countedLevels(input: MasteryEvidenceInput, correct: boolean): Set<QuestionLevel> {
  const baseline = input.attemptKind === 'baseline';
  const out = new Set<QuestionLevel>();
  for (const x of input.responses) {
    if (x.correct === correct && masteryEvidenceWeight(x, baseline, M) !== null) out.add(x.level);
  }
  return out;
}

function minEvidence(level: QuestionLevel): number {
  const [l1, l2, l3, l4] = M.minWeightedEvidence;
  return { 1: l1, 2: l2, 3: l3, 4: l4 }[level];
}

describe('D-03 §12 invariants (property-based)', () => {
  it('1: level ∈ {0..4} and every resulting state is valid', () => {
    forEachStep(({ update }) => {
      assert.ok([0, 1, 2, 3, 4].includes(update.state.level));
      validateMasteryState(update.state, M);
    });
  });

  it('6 & 6a: at most one level of change per event, no skipping (decision B, MAS-03)', () => {
    forEachStep(({ input, update }) => {
      assert.ok(Math.abs(update.state.level - input.state.level) <= 1);
    });
  });

  it('2: a correct-only event never lowers the level; an incorrect-only event never raises it (A6)', () => {
    forEachStep(({ input, update }) => {
      if (input.responses.every((x) => x.correct)) assert.ok(update.state.level >= input.state.level);
      if (input.responses.every((x) => !x.correct)) assert.ok(update.state.level <= input.state.level);
    });
  });

  it('6c: regression only with a new incorrect counted response at a failing level j ≤ L, or D falling below 0.50 (Q-10)', () => {
    forEachStep(({ input, update }) => {
      if (update.outcome !== 'applied' || update.regression === null) return;
      const r = update.regression;
      if (r.kind === 'window') {
        assert.ok(r.level <= input.state.level);
        assert.ok(countedLevels(input, false).has(r.level));
        const stats = levelWindowStats(update.state.windows[r.level]);
        assert.ok(stats.weightedEvidence >= minEvidence(r.level) && stats.smoothedAccuracy < M.regressThreshold);
      } else {
        assert.ok(input.retentionBefore !== null && input.retentionAfter !== null);
        assert.ok(input.retentionAfter < input.retentionBefore && input.retentionAfter < M.regressThreshold);
      }
    });
  });

  it('6c: no new incorrect counted response and D not falling below 0.50 ⇒ no regression (stale windows, rising D)', () => {
    forEachStep(({ input, update }) => {
      const dFellBelow =
        input.retentionBefore !== null &&
        input.retentionAfter !== null &&
        input.retentionAfter < input.retentionBefore &&
        input.retentionAfter < M.regressThreshold;
      if (countedLevels(input, false).size === 0 && !dFellBelow) {
        assert.ok(update.state.level >= input.state.level);
        if (update.outcome === 'applied') assert.equal(update.regression, null);
      }
    });
  });

  it('6d & Q-16: a regressing event drops exactly one level, emits exactly one matching regression code, never advances', () => {
    forEachStep(({ input, update }) => {
      if (update.outcome !== 'applied') return;
      const regressionCodes = codes(update).filter((c) => c === 'MAS_REGRESSED' || c === 'MAS_RETENTION_GATE_REGRESSED');
      if (update.regression === null) {
        assert.deepEqual(regressionCodes, []);
        return;
      }
      assert.equal(update.state.level, input.state.level - 1);
      assert.deepEqual(regressionCodes, [update.regression.kind === 'window' ? 'MAS_REGRESSED' : 'MAS_RETENTION_GATE_REGRESSED']);
      assert.ok(!codes(update).includes('MAS_LEVEL_ATTAINED'));
      assert.ok(!codes(update).includes('MAS_RETENTION_GATE'));
    });
  });

  it('3: L4 is never cleared with V₄ < 3, fewer than 2 correct days, or baseline evidence', () => {
    forEachStep(({ input, update }) => {
      if (update.state.level === 4 && input.state.level < 4) {
        const stats = levelWindowStats(update.state.windows[4]);
        assert.ok(stats.weightedEvidence >= 3);
        assert.ok(stats.correctDays >= 2);
        assert.equal(stats.containsBaseline, false);
        assert.equal(update.state.levelFourClearedOn, input.assessedOn);
      }
      assert.equal(update.state.level === 4, update.state.levelFourClearedOn !== null);
    });
  });

  it('4 & 6b: every exit is an active L4 LU with a successful first-time L4 check on or after Day 21', () => {
    forEachStep(({ input, update }) => {
      if (update.outcome !== 'applied' || !update.exited) return;
      assert.equal(input.status, 'active');
      assert.equal(update.state.level, 4);
      assert.ok(daysBetween(addDays(input.anchorOn, P.interval.minCycleDays), input.assessedOn) >= 0);
      const baseline = input.attemptKind === 'baseline';
      let w = 0;
      let c = 0;
      for (const x of input.responses) {
        const v = x.level === 4 ? masteryEvidenceWeight(x, baseline, M) : null;
        if (v !== null) {
          w += v;
          if (x.correct) c += v;
        }
      }
      assert.ok(w > 0 && c / w >= M.attainThreshold);
    });
  });

  it('5: an exited LU changes only through manual revision (EXIT-02/03)', () => {
    forEachStep(({ input, update }) => {
      if (input.status === 'exited' && input.attemptKind !== 'manual_revision') {
        assert.equal(update.outcome, 'not_applied');
        assert.equal(update.state, input.state);
      }
      if (input.status !== 'active' && update.outcome === 'applied') assert.equal(update.exited, false);
    });
  });

  it('8: only first responses count — an event of repeats leaves every window unchanged', () => {
    forEachStep(({ input, update }) => {
      if (input.responses.every((x) => !x.firstTime)) assert.deepEqual(update.state.windows, input.state.windows);
    });
  });

  it('windows hold at most N_WINDOW entries and never contain baseline evidence at L4', () => {
    forEachStep(({ update }) => {
      for (const l of [1, 2, 3, 4] as const) assert.ok(update.state.windows[l].length <= M.windowSize);
      assert.ok(update.state.windows[4].every((e) => !e.baseline));
    });
  });

  it('9: deterministic replay gives identical levels, states and exits', () => {
    fc.assert(
      fc.property(sequenceArb, (events) => {
        assert.deepEqual(run(events), run(events));
      }),
      { seed: PROPERTY_SEED, numRuns: 150 },
    );
  });

  it('non-vacuity guard: the seeded sequences reach window and retention-gate regression, L4 clearance and exit', () => {
    const counts = { window: 0, gate: 0, l4: 0, exits: 0, waiting: 0 };
    for (const specs of fc.sample(sequenceArb, { seed: PROPERTY_SEED, numRuns: RUNS.numRuns })) {
      for (const { update } of run(specs)) {
        if (update.outcome !== 'applied') continue;
        if (update.regression?.kind === 'window') counts.window++;
        if (update.regression?.kind === 'retention_gate') counts.gate++;
        if (codes(update).includes('MAS_L4_CLEARED')) counts.l4++;
        if (codes(update).includes('MAS_EXIT_WAITING_DAY21')) counts.waiting++;
        if (update.exited) counts.exits++;
      }
    }
    for (const [name, n] of Object.entries(counts)) assert.ok(n > 0, `no ${name} events generated`);
  });

  it('§3.6: M ∈ [0, 1] for every level and availability', () => {
    fc.assert(
      fc.property(fc.constantFrom<MasteryLevel>(0, 1, 2, 3, 4), fc.constantFrom<MasteryLevel>(0, 1, 2, 3, 4), (level, avail) => {
        const { score } = masteryScore(level, avail);
        assert.ok(score >= 0 && score <= 1);
      }),
      RUNS,
    );
  });
});
