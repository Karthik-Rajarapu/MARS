/** D-01 §12 invariants as property tests (fixed seed, D-22). */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import {
  applyRetentionEvidence,
  createRetentionState,
  predictedRecall,
  validateRetentionState,
  type AttemptKind,
  type RetentionEvidenceInput,
  type RetentionResponse,
  type RetentionState,
} from '../src/retention/retention.ts';
import { daysBetween } from '../src/time/local-date.ts';
import { ANCHOR, PROPERTY_SEED, day } from './support.ts';

const RUNS = { seed: PROPERTY_SEED, numRuns: 1000 };
const target = P.retention.recallTarget;

const responseArb: fc.Arbitrary<RetentionResponse> = fc.record({
  correct: fc.boolean(),
  difficulty: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: null }),
  mappedLuCount: fc.integer({ min: 1, max: 5 }),
});

const responsesArb = fc.array(responseArb, { minLength: 1, maxLength: 12 });

const evidenceKindArb: fc.Arbitrary<AttemptKind> = fc.constantFrom(
  'primary_recommended',
  'primary_topic_focus',
  'extension',
  'retry',
  'debt_clearing',
  'post_log',
  'manual_revision',
  'gdl',
);

/** Any valid state: either fresh, or with evidence (C_cum ≤ W_cum, D defined). */
const stateArb: fc.Arbitrary<RetentionState> = fc.oneof(
  fc.integer({ min: 0, max: 30 }).map((d) => createRetentionState(day(d), P)),
  fc
    .record({
      h: fc.double({ min: 1, max: 365, noNaN: true }),
      d: fc.double({ min: 0, max: 1, noNaN: true }),
      w: fc.double({ min: 0.25, max: 200, noNaN: true }),
      frac: fc.double({ min: 0, max: 1, noNaN: true }),
      on: fc.integer({ min: 0, max: 30 }),
    })
    .map(({ h, d, w, frac, on }) => ({
      halfLifeDays: h,
      demonstratedRetention: d,
      cumulativeWeight: w,
      cumulativeCorrectWeight: w * frac,
      lastEvidenceOn: day(on),
    })),
);

const eventArb = fc.record({
  state: stateArb,
  responses: responsesArb,
  gap: fc.integer({ min: 0, max: 120 }),
  scheduledIntervalDays: fc.integer({ min: 1, max: 60 }),
  attemptKind: evidenceKindArb,
});

function input(e: {
  state: RetentionState;
  responses: RetentionResponse[];
  gap: number;
  scheduledIntervalDays: number;
  attemptKind: AttemptKind;
}): RetentionEvidenceInput {
  const assessedOn = day(dayOffset(e.state) + e.gap);
  return { state: e.state, status: 'active', attemptKind: e.attemptKind, responses: e.responses, assessedOn, scheduledIntervalDays: e.scheduledIntervalDays };
}

function dayOffset(state: RetentionState): number {
  return daysBetween(ANCHOR, state.lastEvidenceOn);
}

function applyOk(e: Parameters<typeof input>[0]) {
  const u = applyRetentionEvidence(input(e), P);
  assert.equal(u.outcome, 'applied');
  return u;
}

describe('D-01 §12 invariants (property-based)', () => {
  it('1: 0 ≤ D ≤ 1 and H_MIN ≤ H ≤ H_MAX after every event; the state stays valid', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const u = applyOk(e);
        const d = u.state.demonstratedRetention;
        assert.ok(d !== null && d >= 0 && d <= 1);
        assert.ok(u.state.halfLifeDays >= 1 && u.state.halfLifeDays <= 365);
        validateRetentionState(u.state, P.retention);
      }),
      RUNS,
    );
  });

  it('3: D′ lies between D and p (D′ = p on first evidence); all-correct never lowers D, all-wrong never raises it', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const u = applyOk(e);
        const p = u.evidence.accuracy;
        const prior = e.state.demonstratedRetention;
        const next = u.state.demonstratedRetention;
        assert.ok(next !== null);
        if (prior === null) {
          assert.equal(next, p);
          return;
        }
        assert.ok(next >= Math.min(prior, p) && next <= Math.max(prior, p));
        if (e.responses.every((r) => r.correct)) assert.ok(next >= prior);
        if (e.responses.every((r) => !r.correct)) assert.ok(next <= prior);
      }),
      RUNS,
    );
  });

  it('4: p ≥ R_TARGET ⇒ H′ ≥ H, and p < R_TARGET ⇒ H′ ≤ H', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const u = applyOk(e);
        if (u.evidence.accuracy >= target) assert.ok(u.state.halfLifeDays >= e.state.halfLifeDays);
        else assert.ok(u.state.halfLifeDays <= e.state.halfLifeDays);
      }),
      RUNS,
    );
  });

  it('5: same local day as t_last ⇒ H′ ≤ H', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const u = applyOk({ ...e, gap: 0 });
        assert.ok(u.state.halfLifeDays <= e.state.halfLifeDays);
      }),
      RUNS,
    );
  });

  it('1 & 6: R(t) ∈ (0, 1] and non-increasing in t, across the underflow region (Q-22)', () => {
    const elapsed = fc.oneof(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 2_900_000 }));
    fc.assert(
      fc.property(stateArb, elapsed, elapsed, (s, a, b) => {
        const base = dayOffset(s);
        const [t1, t2] = a <= b ? [a, b] : [b, a];
        const r1 = predictedRecall(s, day(base + t1), P);
        const r2 = predictedRecall(s, day(base + t2), P);
        assert.ok(r1 > 0 && r1 <= 1 && r2 > 0 && r2 <= 1);
        assert.ok(r2 <= r1);
      }),
      RUNS,
    );
  });

  it('7: exited LUs never change except via manual_revision', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        fc.pre(e.attemptKind !== 'manual_revision');
        const u = applyRetentionEvidence({ ...input(e), status: 'exited', scheduledIntervalDays: null }, P);
        assert.equal(u.outcome, 'not_applied');
        assert.equal(u.state, e.state);
      }),
      RUNS,
    );
  });

  it('Q-20: manual revision of an exited LU equals an on-time active review (neutral B = 1.0)', () => {
    fc.assert(
      fc.property(eventArb, fc.integer({ min: 1, max: 120 }), (e, gap) => {
        const exited = applyRetentionEvidence(
          { ...input({ ...e, gap }), status: 'exited', attemptKind: 'manual_revision', scheduledIntervalDays: null },
          P,
        );
        const onTime = applyRetentionEvidence(
          { ...input({ ...e, gap }), status: 'active', attemptKind: 'manual_revision', scheduledIntervalDays: gap },
          P,
        );
        assert.equal(exited.outcome, 'applied');
        assert.equal(onTime.outcome, 'applied');
        assert.deepEqual(exited.state, onTime.state);
        if (exited.outcome === 'applied' && exited.evidence.accuracy >= target) {
          assert.equal(exited.evidence.spacingFactor, 1);
        }
      }),
      RUNS,
    );
  });

  it('8: replaying the same evidence gives bit-identical state', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ responses: responsesArb, gap: fc.integer({ min: 0, max: 30 }), scheduledIntervalDays: fc.integer({ min: 1, max: 60 }), attemptKind: evidenceKindArb }), { minLength: 1, maxLength: 15 }), (events) => {
        const replay = () => {
          let s = createRetentionState(ANCHOR, P);
          const trace: unknown[] = [];
          for (const ev of events) {
            const u = applyRetentionEvidence(input({ ...ev, state: s }), P);
            trace.push(u);
            s = u.state;
          }
          return trace;
        };
        assert.deepEqual(replay(), replay());
      }),
      { seed: PROPERTY_SEED, numRuns: 300 },
    );
  });

  it('baseline evidence never changes LU retention', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const u = applyRetentionEvidence({ ...input(e), attemptKind: 'baseline' }, P);
        assert.equal(u.outcome, 'not_applied');
        assert.equal(u.state, e.state);
      }),
      RUNS,
    );
  });
});
