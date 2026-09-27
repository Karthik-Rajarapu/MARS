// D-01 §12 invariants as fast-check properties (fixed seed: failures are reproducible).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  PARAMETERS_V1,
  addDays,
  daysBetween,
  demonstratedRetention,
  freezeRetentionAtExit,
  initialRetentionState,
  localDate,
  predictedRecall,
  questionId,
  updateRetention,
} from '../../src/index.js';
import type { LearningUnitResponseEvidence, QuizKind, RetentionEvidenceEvent, RetentionState } from '../../src/index.js';
import { PROPERTY_RUN } from '../support/property.js';
import { LU } from '../support/retention.js';

const P = PARAMETERS_V1;
const R = P.retention;
const DAY0 = localDate(2026, 10, 1);

// ---------------------------------------------------------------------------
// Arbitraries

const arbResponse: fc.Arbitrary<LearningUnitResponseEvidence> = fc.record({
  id: fc.integer({ min: 1, max: 1_000_000 }),
  correct: fc.boolean(),
  difficulty: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: null }),
  unitMultiplicity: fc.integer({ min: 1, max: 4 }),
}).map(({ id, correct, difficulty, unitMultiplicity }) => ({
  questionId: questionId(`q-${id}`),
  correct,
  confidence: null,
  level: 1 as const,
  sourceType: 'trusted_database' as const,
  examEquivalent: false,
  difficulty,
  firstResponse: true,
  baseline: false,
  unitMultiplicity,
}));

const arbKind: fc.Arbitrary<QuizKind> = fc.constantFrom('primary_recommended', 'primary_topic_focus', 'retry', 'extension', 'debt_clearing', 'post_log');

/** One evidence step: whole days after the previous evidence (0 = same day), an I_sched and responses. */
const arbStep = fc.record({
  gapDays: fc.integer({ min: 0, max: 45 }),
  scheduledIntervalDays: fc.integer({ min: 1, max: 60 }),
  responses: fc.array(arbResponse, { minLength: 1, maxLength: 8 }),
  quizKind: arbKind,
});

type Step = { gapDays: number; scheduledIntervalDays: number; responses: LearningUnitResponseEvidence[]; quizKind: QuizKind };

function toEvent(state: RetentionState, step: Step): RetentionEvidenceEvent {
  return {
    date: addDays(state.lastEvidenceDate, step.gapDays),
    quizKind: step.quizKind,
    scheduledIntervalDays: step.scheduledIntervalDays,
    evidence: { learningUnitId: LU, responses: step.responses },
  };
}

function replay(steps: readonly Step[]): RetentionState {
  return steps.reduce((state, step) => updateRetention(state, toEvent(state, step), P).value.state, initialRetentionState(LU, DAY0, P));
}

/** Any reachable state: an initial state followed by 0..6 evidence steps. */
const arbState = fc.array(arbStep, { maxLength: 6 }).map(replay);

const allCorrect = (step: Step) => ({ ...step, responses: step.responses.map((r) => ({ ...r, correct: true })) });
const allWrong = (step: Step) => ({ ...step, responses: step.responses.map((r) => ({ ...r, correct: false })) });

// ---------------------------------------------------------------------------

describe('D-01 invariants (property-based)', () => {
  it('invariant 8: replaying identical evidence gives bit-identical state', () => {
    fc.assert(
      fc.property(fc.array(arbStep, { maxLength: 8 }), (steps) => {
        assert.deepEqual(replay(steps), replay(steps));
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 1: 0 ≤ D ≤ 1 and H_MIN ≤ H ≤ H_MAX in every reachable state', () => {
    fc.assert(
      fc.property(arbState, (s) => {
        const d = demonstratedRetention(s);
        assert.ok(d === null || (d >= 0 && d <= 1), `D = ${d}`);
        assert.ok(s.halfLifeDays >= R.minHalfLifeDays && s.halfLifeDays <= R.maxHalfLifeDays, `H = ${s.halfLifeDays}`);
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 1: 0 < R(t) ≤ 1 while Δt stays within double-precision range (Δt ≤ 1000 · H_MIN)', () => {
    fc.assert(
      fc.property(arbState, fc.integer({ min: 0, max: 1000 }), (s, k) => {
        const recall = predictedRecall(s, addDays(s.lastEvidenceDate, k));
        assert.ok(recall > 0 && recall <= 1, `R = ${recall}`);
      }),
      PROPERTY_RUN,
    );
  });

  it('R(t_last) = 1: zero elapsed days means full recall', () => {
    fc.assert(
      fc.property(arbState, (s) => {
        assert.equal(predictedRecall(s, s.lastEvidenceDate), 1);
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 6: R(t) is non-increasing in t for a fixed state', () => {
    fc.assert(
      fc.property(arbState, fc.integer({ min: 0, max: 500 }), fc.integer({ min: 0, max: 500 }), (s, a, b) => {
        const [early, late] = a <= b ? [a, b] : [b, a];
        assert.ok(predictedRecall(s, addDays(s.lastEvidenceDate, late)) <= predictedRecall(s, addDays(s.lastEvidenceDate, early)));
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 2: time passing alone never changes D or H (displayed retention takes no date)', () => {
    fc.assert(
      fc.property(arbState, fc.integer({ min: 0, max: 400 }), (s, k) => {
        const before = { d: demonstratedRetention(s), h: s.halfLifeDays };
        predictedRecall(s, addDays(s.lastEvidenceDate, k)); // evaluating recall is side-effect free
        assert.deepEqual({ d: demonstratedRetention(s), h: s.halfLifeDays }, before);
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 3: D′ lies between D_prev and p (or equals p on first evidence)', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const { state, event } = updateRetention(s, toEvent(s, step), P).value;
        assert.ok(event);
        const next = state.demonstratedRetention;
        assert.ok(next !== null);
        const prev = s.demonstratedRetention;
        if (prev === null) assert.equal(next, event.accuracy);
        else {
          const lo = Math.min(prev, event.accuracy);
          const hi = Math.max(prev, event.accuracy);
          assert.ok(next >= lo - 1e-12 && next <= hi + 1e-12, `${lo} ≤ ${next} ≤ ${hi}`);
        }
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 3: an all-correct event never lowers D; an all-incorrect event never raises it', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const up = updateRetention(s, toEvent(s, allCorrect(step)), P).value.state.demonstratedRetention ?? 0;
        const down = updateRetention(s, toEvent(s, allWrong(step)), P).value.state.demonstratedRetention ?? 0;
        if (s.demonstratedRetention !== null) {
          assert.ok(up >= s.demonstratedRetention);
          assert.ok(down <= s.demonstratedRetention);
        } else {
          assert.deepEqual([up, down], [1, 0]);
        }
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 4: p ≥ R_TARGET ⇒ H′ ≥ H, and p < R_TARGET ⇒ H′ ≤ H', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const { state, event } = updateRetention(s, toEvent(s, step), P).value;
        assert.ok(event);
        if (event.accuracy >= R.targetRecall) assert.ok(state.halfLifeDays >= s.halfLifeDays);
        else assert.ok(state.halfLifeDays <= s.halfLifeDays);
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 5: evidence on the same local day as t_last never grows H', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const sameDay = { ...step, gapDays: 0 };
        const { state } = updateRetention(s, toEvent(s, sameDay), P).value;
        assert.ok(state.halfLifeDays <= s.halfLifeDays);
      }),
      PROPERTY_RUN,
    );
  });

  it('invariant 7: an exited LU changes only through manual_revision evidence', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const frozen = freezeRetentionAtExit(s, P).value;
        assert.deepEqual(updateRetention(frozen, toEvent(frozen, step), P).value.state, frozen);
        const revised = updateRetention(frozen, toEvent(frozen, { ...step, quizKind: 'manual_revision' }), P).value;
        assert.ok(revised.event !== null);
        assert.equal(revised.state.frozen, true);
      }),
      PROPERTY_RUN,
    );
  });

  it('evidence accounting: W_cum and C_cum grow by exactly the event W and Σ w·c; t_last moves to the event date', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const ev = toEvent(s, step);
        const { state, event } = updateRetention(s, ev, P).value;
        assert.ok(event);
        assert.ok(Math.abs(state.cumulativeEvidenceWeight - (s.cumulativeEvidenceWeight + event.evidenceWeight)) <= 1e-9);
        assert.ok(Math.abs(state.cumulativeCorrectWeight - (s.cumulativeCorrectWeight + event.accuracy * event.evidenceWeight)) <= 1e-9);
        assert.equal(daysBetween(state.lastEvidenceDate, ev.date), 0);
      }),
      PROPERTY_RUN,
    );
  });

  it('parameter-version preservation: every result and state carries the ParameterSet versions', () => {
    fc.assert(
      fc.property(arbState, arbStep, (s, step) => {
        const result = updateRetention(s, toEvent(s, step), P);
        assert.deepEqual(
          [result.parameterVersion, result.modelVersion, result.value.state.parameterVersion, result.value.state.modelVersion],
          [P.parameterVersion, P.modelVersion, P.parameterVersion, P.modelVersion],
        );
      }),
      PROPERTY_RUN,
    );
  });
});
