/**
 * Golden replay fixtures (TECHNICAL_ARCHITECTURE §7; audit F8).
 *
 * Each fixture is a sequence of events for one LU, logged on Day 0. Every step is applied through the
 * real core (D-23: D-01 → D-03 → D-02, plus the re-entry transition), and its result is compared with
 * expectations derived **by hand from the decision records**, not captured from the implementation:
 * - continuous values (D, H, p) as closed forms and compared within the D-22 tolerance of 1e-9,
 * - levels, stages, statuses, cycles, day offsets, intervals and spacing factors exactly,
 * - reason codes as exact ordered lists.
 *
 * The fixtures record the engine and parameter-set versions they were derived for. If behavior changes,
 * re-derive the affected expectations and bump ENGINE_VERSION in the same change.
 */
import type { MasteryLevel, QuestionLevel } from '../../src/mastery/mastery.ts';
import type { AttemptKind } from '../../src/retention/retention.ts';
import type { LadderStage, ScheduleStatus } from '../../src/scheduling/interval.ts';
import type { LuEvidenceResponse } from '../../src/evidence/evidence.ts';

/** D-01 §3: H0 = 1 / log2(1 / R_TARGET), R_TARGET = 0.80 (≈ 3.106 days). */
const H0 = 1 / Math.log2(1 / 0.8);
/** D-01 §4: H_MAX. */
const H_MAX = 365;

export interface ReplayExpectation {
  readonly exited: boolean;
  readonly retention: {
    readonly outcome: 'applied' | 'not_applied';
    readonly demonstrated: number | null;
    readonly halfLife: number;
    /** p and B for an applied event (B null when Step 4 uses none). */
    readonly accuracy?: number;
    readonly spacing?: number | null;
    readonly codes: readonly string[];
  };
  readonly mastery: { readonly level: MasteryLevel; readonly codes: readonly string[] };
  readonly schedule: {
    readonly status: ScheduleStatus;
    readonly anchorDay: number;
    readonly cycle: number;
    readonly stage: LadderStage;
    readonly nextDueDay: number | null;
    readonly scheduledInterval: number | null;
    readonly exitedOnDay: number | null;
    /** null when D-02 computed nothing for the event (no D-01 evidence). */
    readonly codes: readonly string[] | null;
  };
}

export type ReplayStep =
  | {
      readonly op: 'assess';
      readonly label: string;
      readonly onDay: number;
      readonly kind: AttemptKind;
      readonly responses: readonly LuEvidenceResponse[];
      readonly expect: ReplayExpectation;
    }
  | { readonly op: 'reenter'; readonly label: string; readonly onDay: number; readonly expect: ReplayExpectation };

export interface ReplayFixture {
  readonly name: string;
  readonly engineVersion: string;
  readonly parameterSetVersion: string;
  readonly steps: readonly ReplayStep[];
}

/** One answered response; L3/L4 are official PYQs, L1/L2 trusted questions; easy (d = 0) unless given. */
function r(level: QuestionLevel, correct: boolean, opts: { readonly difficulty?: number; readonly firstTime?: boolean } = {}): LuEvidenceResponse {
  return {
    correct,
    difficulty: opts.difficulty ?? 0,
    mappedLuCount: 1,
    level,
    source: level >= 3 ? 'official_pyq' : 'trusted',
    examEquivalent: false,
    firstTime: opts.firstTime ?? true,
  };
}
const many = (n: number, response: LuEvidenceResponse): LuEvidenceResponse[] => Array.from({ length: n }, () => response);

// D-02 reason lists that recur.
const STEP_UP = ['SCH_LADDER_STEP', 'SCH_ADAPTIVE_LONGER'];
const CEILING_STEP_UP = ['SCH_CALIBRATION_CHECKPOINT', ...STEP_UP];
const CAPPED_CEILING_STEP_UP = ['SCH_INTERVAL_CAPPED', ...CEILING_STEP_UP];

/**
 * Fixture 1 — the perfect student (D-02 Example 2, D-03 §3.5): 4/4 at every review, one level per event.
 * H triples on every on-time review (p = 1, B = 1, G = 3): H = 3ⁿ·H0. Calibration ceilings give Days 3, 7, 21.
 * Day 21: L4 cleared (V = 4, acc 5/6, days {7, 21}) and E2/E3 hold → exit, with **no due date** (F1).
 */
const PERFECT_TO_EXIT: readonly ReplayStep[] = [
  {
    op: 'assess',
    label: 'Day 1: L1 attained (L2 also meets A1–A6, capped by decision B); I = 3 capped at the Day-3 checkpoint',
    onDay: 1,
    kind: 'primary_recommended',
    responses: [r(1, true), r(1, true), r(2, true), r(2, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 1, halfLife: 3 * H0, accuracy: 1, spacing: 1, codes: ['RET_FIRST_EVIDENCE', 'RET_STRENGTHENED'] },
      mastery: { level: 1, codes: ['MAS_LEVEL_ATTAINED', 'MAS_ADVANCEMENT_CAPPED'] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 1, nextDueDay: 3, scheduledInterval: 2, exitedOnDay: null, codes: CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 3: L2 attained (V = 3, acc 0.8); I_sched 2 = Δt → B = 1',
    onDay: 3,
    kind: 'primary_recommended',
    responses: [r(1, true), r(2, true), r(3, true), r(3, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 1, halfLife: 9 * H0, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED'] },
      mastery: { level: 2, codes: ['MAS_LEVEL_ATTAINED'] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 2, nextDueDay: 7, scheduledInterval: 4, exitedOnDay: null, codes: CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 7: L3 attained (V = 4, acc 5/6, days {3, 7}); I = 23 capped at the Day-21 checkpoint',
    onDay: 7,
    kind: 'primary_recommended',
    responses: [r(3, true), r(3, true), r(4, true), r(4, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 1, halfLife: 27 * H0, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED'] },
      mastery: { level: 3, codes: ['MAS_LEVEL_ATTAINED'] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 3, nextDueDay: 21, scheduledInterval: 14, exitedOnDay: null, codes: CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 21: L4 cleared (V = 4, acc 5/6, days {7, 21}) and EXIT-01 met → exited, no due date (F1 regression)',
    onDay: 21,
    kind: 'primary_recommended',
    responses: [r(3, true), r(3, true), r(4, true), r(4, true)],
    expect: {
      exited: true,
      retention: { outcome: 'applied', demonstrated: 1, halfLife: 81 * H0, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED'] },
      mastery: { level: 4, codes: ['MAS_LEVEL_ATTAINED', 'MAS_L4_CLEARED', 'MAS_EXITED'] },
      schedule: { status: 'exited', anchorDay: 0, cycle: 1, stage: 3, nextDueDay: null, scheduledInterval: null, exitedOnDay: 21, codes: [] },
    },
  },
];

/**
 * Fixture 2 — a failed review with regression, then recovery.
 * Day 7: four wrong L2 answers at d = 0.5 (w = 0.75 each, W = 3, p = 0): D' = 2/5, G = G_MIN → H = 4.5·H0,
 * ladder reset (C4: I = 1). The L2 window becomes [✓✓✗✗✗✗], acc 3/8 < 0.5 → L1 (window branch, Q-16).
 */
const FAILED_REVIEW_AND_RECOVERY: readonly ReplayStep[] = [
  PERFECT_TO_EXIT[0] as ReplayStep,
  {
    op: 'assess',
    label: 'Day 3: L2 attained (V = 4, acc 5/6)',
    onDay: 3,
    kind: 'primary_recommended',
    responses: [r(1, true), r(1, true), r(2, true), r(2, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 1, halfLife: 9 * H0, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED'] },
      mastery: { level: 2, codes: ['MAS_LEVEL_ATTAINED'] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 2, nextDueDay: 7, scheduledInterval: 4, exitedOnDay: null, codes: CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 7: all wrong → D 0.4, H halved, ladder reset, due tomorrow; L2 window 0.375 → regress to L1',
    onDay: 7,
    kind: 'primary_recommended',
    responses: many(4, r(2, false, { difficulty: 0.5 })),
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 2 / 5, halfLife: 4.5 * H0, accuracy: 0, spacing: null, codes: ['RET_WEAKENED'] },
      mastery: { level: 1, codes: ['MAS_REGRESSED'] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 0, nextDueDay: 8, scheduledInterval: 1, exitedOnDay: null, codes: ['SCH_LADDER_RESET', 'SCH_RECOVERY_NEXT_DAY'] },
    },
  },
  {
    op: 'assess',
    label: 'Day 8: recovery 4/4 → D 0.8, H = 13.5·H0, I_adapt 13.5 → I 10 (Day-21 ceiling not binding); L2 window still 3/8',
    onDay: 8,
    kind: 'primary_recommended',
    responses: [r(1, true), r(1, true), r(2, true), r(2, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 0.8, halfLife: 13.5 * H0, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED'] },
      mastery: { level: 1, codes: [] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 1, nextDueDay: 18, scheduledInterval: 10, exitedOnDay: null, codes: STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 18: L2 re-attained (window [✓×6], acc 7/8); I = 30 capped at the Day-21 checkpoint',
    onDay: 18,
    kind: 'primary_recommended',
    responses: many(4, r(2, true)),
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: (2 * 0.8 + 4) / 6, halfLife: 40.5 * H0, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED'] },
      mastery: { level: 2, codes: ['MAS_LEVEL_ATTAINED'] },
      schedule: { status: 'active', anchorDay: 0, cycle: 1, stage: 2, nextDueDay: 21, scheduledInterval: 3, exitedOnDay: null, codes: CEILING_STEP_UP },
    },
  },
];

const EXITED_DAY21 = { status: 'exited', anchorDay: 0, cycle: 1, stage: 3, nextDueDay: null, scheduledInterval: null, exitedOnDay: 21 } as const;
/** Cycle 2 is anchored on Day 52. Its H stays at H_MAX: every success multiplies H ≥ 1 and is capped. */
const C2 = { status: 'active', anchorDay: 52, cycle: 2, exitedOnDay: null } as const;

/**
 * Fixture 3 — exit, no resurfacing, weak manual revision, re-entry (Q-29), and a second cycle to exit.
 * D after the manual revision: p = 1/3.25, D' = (2·1 + 1)/5.25 = 4/7; H = 81·H0 × max(0.5, p/0.8) = 40.5·H0.
 * Re-entry keeps D and H. New Day 1 (Day 53): Δt = 2 from t_last (Day 51), I_sched = 1 → B = 1.5, G = 4,
 * H = 162·H0 → capped at 365. Ceilings apply again: Days 55, 59, 73. L4 is re-cleared on new Day 10
 * (Day 62) but exit waits for new Day 21 (Day 73). D follows D' = (2D + W)/(2 + W) at p = 1.
 */
const REENTRY_AFTER_EXIT: readonly ReplayStep[] = [
  ...PERFECT_TO_EXIT,
  {
    op: 'assess',
    label: 'Day 30: a non-manual attempt on an exited LU changes nothing (EXIT-02)',
    onDay: 30,
    kind: 'primary_recommended',
    responses: [r(4, false)],
    expect: {
      exited: false,
      retention: { outcome: 'not_applied', demonstrated: 1, halfLife: 81 * H0, codes: ['RET_FROZEN_EXITED'] },
      mastery: { level: 4, codes: [] },
      schedule: { ...EXITED_DAY21, codes: null },
    },
  },
  {
    op: 'assess',
    label: 'Day 51: weak manual revision (1/4, repeats) updates D and H; the LU stays exited (EXIT-03)',
    onDay: 51,
    kind: 'manual_revision',
    responses: [r(3, true, { firstTime: false }), ...many(3, r(3, false, { difficulty: 0.5, firstTime: false }))],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 4 / 7, halfLife: 40.5 * H0, accuracy: 1 / 3.25, spacing: null, codes: ['RET_MANUAL_REVISION_EVIDENCE', 'RET_WEAKENED'] },
      mastery: { level: 4, codes: [] },
      schedule: { ...EXITED_DAY21, codes: [] },
    },
  },
  {
    op: 'reenter',
    label: 'Day 52: re-entry confirmed → cycle 2 anchored on Day 52, due Day 53; mastery reset; D and H kept',
    onDay: 52,
    expect: {
      exited: false,
      retention: { outcome: 'not_applied', demonstrated: 4 / 7, halfLife: 40.5 * H0, codes: [] },
      mastery: { level: 0, codes: [] },
      schedule: { ...C2, stage: 0, nextDueDay: 53, scheduledInterval: 1, codes: ['SCH_FIRST_REVIEW_DAY1'] },
    },
  },
  {
    op: 'assess',
    label: 'Day 53 (new Day 1): late success vs I_sched 1 → B 1.5, H capped; I 83 → 60 → new Day-3 ceiling',
    onDay: 53,
    kind: 'primary_recommended',
    responses: [r(1, true), r(1, true), r(2, true), r(2, true)],
    expect: {
      exited: false,
      retention: {
        outcome: 'applied',
        demonstrated: 6 / 7,
        halfLife: H_MAX,
        accuracy: 1,
        spacing: 1.5,
        codes: ['RET_STRENGTHENED', 'RET_STRENGTHENED_AFTER_DELAY', 'RET_HALF_LIFE_CAPPED'],
      },
      mastery: { level: 1, codes: ['MAS_LEVEL_ATTAINED', 'MAS_ADVANCEMENT_CAPPED'] },
      schedule: { ...C2, stage: 1, nextDueDay: 55, scheduledInterval: 2, codes: CAPPED_CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 55 (new Day 3): L2',
    onDay: 55,
    kind: 'primary_recommended',
    responses: [r(1, true), r(2, true), r(3, true), r(3, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 20 / 21, halfLife: H_MAX, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED', 'RET_HALF_LIFE_CAPPED'] },
      mastery: { level: 2, codes: ['MAS_LEVEL_ATTAINED'] },
      schedule: { ...C2, stage: 2, nextDueDay: 59, scheduledInterval: 4, codes: CAPPED_CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 59 (new Day 7): L3',
    onDay: 59,
    kind: 'primary_recommended',
    responses: [r(3, true), r(3, true), r(4, true), r(4, true)],
    expect: {
      exited: false,
      retention: { outcome: 'applied', demonstrated: 62 / 63, halfLife: H_MAX, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED', 'RET_HALF_LIFE_CAPPED'] },
      mastery: { level: 3, codes: ['MAS_LEVEL_ATTAINED'] },
      schedule: { ...C2, stage: 3, nextDueDay: 73, scheduledInterval: 14, codes: CAPPED_CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 62 (new Day 10): early review (Δt 3 vs I_sched 14 → B 0.5); L4 cleared, exit waits for new Day 21',
    onDay: 62,
    kind: 'primary_recommended',
    responses: [r(4, true), r(4, true)],
    expect: {
      exited: false,
      retention: {
        outcome: 'applied',
        demonstrated: 125 / 126,
        halfLife: H_MAX,
        accuracy: 1,
        spacing: 0.5,
        codes: ['RET_STRENGTHENED', 'RET_EARLY_REVIEW_REDUCED_GAIN', 'RET_HALF_LIFE_CAPPED'],
      },
      mastery: { level: 4, codes: ['MAS_LEVEL_ATTAINED', 'MAS_L4_CLEARED', 'MAS_EXIT_WAITING_DAY21'] },
      schedule: { ...C2, stage: 3, nextDueDay: 73, scheduledInterval: 11, codes: CAPPED_CEILING_STEP_UP },
    },
  },
  {
    op: 'assess',
    label: 'Day 73 (new Day 21): successful L4 check → exit of cycle 2, no due date',
    onDay: 73,
    kind: 'primary_recommended',
    responses: [r(4, true), r(4, true)],
    expect: {
      exited: true,
      retention: { outcome: 'applied', demonstrated: 251 / 252, halfLife: H_MAX, accuracy: 1, spacing: 1, codes: ['RET_STRENGTHENED', 'RET_HALF_LIFE_CAPPED'] },
      mastery: { level: 4, codes: ['MAS_EXITED'] },
      schedule: { status: 'exited', anchorDay: 52, cycle: 2, stage: 3, nextDueDay: null, scheduledInterval: null, exitedOnDay: 73, codes: [] },
    },
  },
];

export const REPLAY_FIXTURES: readonly ReplayFixture[] = [
  { name: 'perfect student to L4 exit (D-02 Ex. 2, D-03 §3.5, F1)', engineVersion: '1.0.0', parameterSetVersion: 'v1', steps: PERFECT_TO_EXIT },
  { name: 'failed review: ladder reset, window regression, recovery', engineVersion: '1.0.0', parameterSetVersion: 'v1', steps: FAILED_REVIEW_AND_RECOVERY },
  { name: 'exit, frozen, weak manual revision, re-entry, second-cycle exit (Q-29)', engineVersion: '1.0.0', parameterSetVersion: 'v1', steps: REENTRY_AFTER_EXIT },
];
