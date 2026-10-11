/**
 * D-01 — Retention model.
 *
 * Half-life forgetting R(t) = 2^(−Δt/H) (internal), plus evidence-smoothed demonstrated
 * retention D (displayed). Pure functions: facts + parameters + local dates in, state out.
 * Rules served: RET-01, RET-02, EXIT-02, EXIT-03, BASE-03, CONF-02, LOG-04.
 */
import { InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ParameterSet, RetentionParameters } from '../parameters.ts';
import { assertLocalDate, daysBetween, type LocalDate } from '../time/local-date.ts';

/** Attempt kinds (DOMAIN_MODEL Quiz.kind). */
export type AttemptKind =
  | 'baseline'
  | 'primary_recommended'
  | 'primary_topic_focus'
  | 'extension'
  | 'retry'
  | 'debt_clearing'
  | 'post_log'
  | 'manual_revision'
  | 'gdl';

/** LU status as D-01 §1 uses it. */
export type RetentionStatus = 'active' | 'exited';

/** Per user × LU retention state (D-01 §1 "Prior state"). */
export interface RetentionState {
  /** H, in days, within [H_MIN, H_MAX]. */
  readonly halfLifeDays: number;
  /** D ∈ [0,1]; null means "not yet assessed" (D-01 §6), never 0%. */
  readonly demonstratedRetention: number | null;
  /** W_cum: cumulative evidence weight. */
  readonly cumulativeWeight: number;
  /** C_cum: cumulative correct-weighted evidence (consumed by D-04). */
  readonly cumulativeCorrectWeight: number;
  /** t_last: local date of the last evidence, or the Day-0 log date. */
  readonly lastEvidenceOn: LocalDate;
}

/** One answered question mapped to the LU (D-01 §1 "Responses"). */
export interface RetentionResponse {
  readonly correct: boolean;
  /** Normalized difficulty d ∈ [0,1]; null when the question has none (→ D-01 §4 default). */
  readonly difficulty: number | null;
  /** m: number of LUs the question maps to (integer ≥ 1). */
  readonly mappedLuCount: number;
}

/** One update event: one attempt × one LU. */
export interface RetentionEvidenceInput {
  readonly state: RetentionState;
  readonly status: RetentionStatus;
  readonly attemptKind: AttemptKind;
  /** Answered responses only; unanswered questions produce no evidence (CMP-05, EXT-04). */
  readonly responses: readonly RetentionResponse[];
  /** t: the assessment's local date (injected). */
  readonly assessedOn: LocalDate;
  /**
   * I_sched: the interval D-02 computed at the LU's last interval-computing assessment, read from the
   * persisted RevisionSchedule (`scheduledIntervalDays`), never reconstructed from dates (audit Q-28).
   * Required for an active LU; must be null for an exited LU, which has no schedule (audit Q-20).
   */
  readonly scheduledIntervalDays: number | null;
}

export type RetentionReasonCode =
  | 'RET_FIRST_EVIDENCE'
  | 'RET_STRENGTHENED'
  | 'RET_STRENGTHENED_AFTER_DELAY'
  | 'RET_EARLY_REVIEW_REDUCED_GAIN'
  | 'RET_HELD'
  | 'RET_WEAKENED'
  | 'RET_SAME_DAY_NO_GROWTH'
  | 'RET_HALF_LIFE_CAPPED'
  | 'RET_HALF_LIFE_FLOORED'
  | 'RET_FROZEN_EXITED'
  | 'RET_MANUAL_REVISION_EVIDENCE';

/** Reason codes carry their numeric parameters; text is rendered elsewhere (D-01 §9). */
export interface RetentionReason {
  readonly code: RetentionReasonCode;
  readonly values: Readonly<Record<string, number>>;
}

/** Evidence summary for one event (D-01 §2). */
export interface EventEvidence {
  /** W: total evidence weight. */
  readonly weight: number;
  /** Σ w·c. */
  readonly correctWeight: number;
  /** p: weighted accuracy. */
  readonly accuracy: number;
  /** G: half-life growth factor. */
  readonly growthFactor: number;
  /** B: spacing factor; null when Step 4 does not use it. */
  readonly spacingFactor: number | null;
  /** Δt: whole local days since t_last. */
  readonly elapsedDays: number;
}

export type RetentionUpdate =
  | {
      readonly outcome: 'applied';
      readonly state: RetentionState;
      readonly evidence: EventEvidence;
      readonly reasons: readonly RetentionReason[];
      readonly parameterSetVersion: string;
      readonly engineVersion: string;
    }
  | {
      readonly outcome: 'not_applied';
      /** Baseline is not applied to LU retention (D-01 §5, BASE-03); exited LUs are frozen (EXIT-02). */
      readonly cause: 'baseline_not_applied' | 'exited_frozen';
      readonly state: RetentionState;
      readonly reasons: readonly RetentionReason[];
      readonly parameterSetVersion: string;
      readonly engineVersion: string;
    };

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new InvalidInputError(`${name} must be a finite number, got ${value}`);
  }
}

function assertUnitInterval(value: number, name: string): void {
  assertFinite(value, name);
  if (value < 0 || value > 1) {
    throw new InvalidInputError(`${name} must be in [0, 1], got ${value}`);
  }
}

/** B for manual revision of an exited LU, which has no I_sched (D-01 §3 Step 4, audit Q-20). */
const NEUTRAL_SPACING_FACTOR = 1;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** H0 = 1 / log2(1 / R_TARGET): derived so R reaches R_TARGET exactly at Day 1 (D-01 §3). */
export function initialHalfLifeDays(params: RetentionParameters): number {
  return 1 / Math.log2(1 / params.recallTarget);
}

/** Initial state at the Day-0 log (D-01 §3 "Initial state"). */
export function createRetentionState(loggedOn: LocalDate, params: ParameterSet): RetentionState {
  assertLocalDate(loggedOn, 'loggedOn');
  return {
    halfLifeDays: initialHalfLifeDays(params.retention),
    demonstratedRetention: null,
    cumulativeWeight: 0,
    cumulativeCorrectWeight: 0,
    lastEvidenceOn: loggedOn,
  };
}

/** Step 1: w = (1/m) × (c = 1 ? 1 : 1 − κ·d). */
export function responseWeight(response: RetentionResponse, params: RetentionParameters): number {
  validateResponse(response);
  const difficulty = response.difficulty ?? params.missingDifficulty;
  const base = response.correct ? 1 : 1 - params.wrongHardDiscount * difficulty;
  return base / response.mappedLuCount;
}

function validateResponse(response: RetentionResponse): void {
  if (!Number.isSafeInteger(response.mappedLuCount) || response.mappedLuCount < 1) {
    throw new InvalidInputError(`mappedLuCount must be an integer ≥ 1, got ${response.mappedLuCount}`);
  }
  if (response.difficulty !== null) {
    assertUnitInterval(response.difficulty, 'difficulty');
  }
}

/** Validates a state against D-01 §4 bounds and its own consistency. */
export function validateRetentionState(state: RetentionState, params: RetentionParameters): void {
  assertLocalDate(state.lastEvidenceOn, 'lastEvidenceOn');
  assertFinite(state.halfLifeDays, 'halfLifeDays');
  if (state.halfLifeDays < params.halfLifeMinDays || state.halfLifeDays > params.halfLifeMaxDays) {
    throw new InvalidInputError(
      `halfLifeDays must be in [${params.halfLifeMinDays}, ${params.halfLifeMaxDays}], got ${state.halfLifeDays}`,
    );
  }
  assertFinite(state.cumulativeWeight, 'cumulativeWeight');
  assertFinite(state.cumulativeCorrectWeight, 'cumulativeCorrectWeight');
  if (state.cumulativeWeight < 0 || state.cumulativeCorrectWeight < 0) {
    throw new InvalidInputError('Cumulative weights must be ≥ 0');
  }
  if (state.cumulativeCorrectWeight > state.cumulativeWeight) {
    throw new InvalidInputError('cumulativeCorrectWeight cannot exceed cumulativeWeight');
  }
  if (state.demonstratedRetention === null) {
    if (state.cumulativeWeight !== 0) {
      throw new InvalidInputError('demonstratedRetention is undefined but evidence exists (W_cum > 0)');
    }
  } else {
    assertUnitInterval(state.demonstratedRetention, 'demonstratedRetention');
    if (state.cumulativeWeight === 0) {
      throw new InvalidInputError('demonstratedRetention is set but there is no evidence (W_cum = 0)');
    }
  }
}

/**
 * Applies one evidence event (D-01 §3 Steps 1–4) to an LU's retention state.
 *
 * - Baseline evidence is not applied to LU retention (D-01 §5, BASE-03).
 * - An exited LU is frozen; only `manual_revision` evidence updates it (EXIT-02, EXIT-03).
 * - Same local day as t_last (Δt = 0): D updates, H may shrink but never grow.
 */
export function applyRetentionEvidence(input: RetentionEvidenceInput, params: ParameterSet): RetentionUpdate {
  const r = params.retention;
  const { state } = input;
  validateRetentionState(state, r);
  if (input.responses.length === 0) {
    throw new InvalidInputError('An evidence event needs at least one answered response');
  }
  for (const response of input.responses) {
    validateResponse(response);
  }
  if (input.status === 'exited') {
    if (input.scheduledIntervalDays !== null) {
      throw new InvalidInputError('An exited LU has no scheduled interval; scheduledIntervalDays must be null');
    }
  } else if (
    input.scheduledIntervalDays === null ||
    !Number.isSafeInteger(input.scheduledIntervalDays) ||
    input.scheduledIntervalDays < 1
  ) {
    throw new InvalidInputError(
      `An active LU needs scheduledIntervalDays as an integer ≥ 1, got ${input.scheduledIntervalDays}`,
    );
  }
  const elapsedDays = daysBetween(state.lastEvidenceOn, input.assessedOn);
  if (elapsedDays < 0) {
    throw new InvalidInputError(
      `assessedOn (${input.assessedOn}) is before the last evidence date (${state.lastEvidenceOn})`,
    );
  }

  if (input.attemptKind === 'baseline') {
    return { outcome: 'not_applied', cause: 'baseline_not_applied', state, reasons: [], parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
  }
  if (input.status === 'exited' && input.attemptKind !== 'manual_revision') {
    return {
      outcome: 'not_applied',
      cause: 'exited_frozen',
      state,
      reasons: [{ code: 'RET_FROZEN_EXITED', values: {} }],
      parameterSetVersion: params.version,
      engineVersion: ENGINE_VERSION,
    };
  }

  // Steps 1–2: W = Σ w, p = Σ (w·c) / W. Every w > 0, so W > 0.
  let weight = 0;
  let correctWeight = 0;
  for (const response of input.responses) {
    const w = responseWeight(response, r);
    weight += w;
    if (response.correct) {
      correctWeight += w;
    }
  }
  const accuracy = correctWeight / weight;

  // Step 3: D' = p on first evidence, else the K-pseudo-count blend. The bound to
  // [min(D, p), max(D, p)] is an exact-math identity (D-01 invariant 3) applied so that
  // floating-point rounding can never move D outside it.
  const priorD = state.demonstratedRetention;
  let nextD: number;
  if (priorD === null) {
    nextD = accuracy;
  } else {
    const k = r.priorPseudoCount;
    const blended = (k * priorD + weight * accuracy) / (k + weight);
    nextD = clamp(blended, Math.min(priorD, accuracy), Math.max(priorD, accuracy));
  }

  // Step 4: half-life update.
  const target = r.recallTarget;
  let growthFactor: number;
  let spacingFactor: number | null = null;
  if (accuracy >= target) {
    if (elapsedDays === 0) {
      growthFactor = 1; // massed practice: no long-term gain
    } else {
      // An exited LU (manual revision) has no I_sched: neutral spacing B = 1.0 (audit Q-20).
      spacingFactor =
        input.scheduledIntervalDays === null
          ? NEUTRAL_SPACING_FACTOR
          : clamp(elapsedDays / input.scheduledIntervalDays, r.spacingMin, r.spacingMax);
      growthFactor = 1 + ((r.growthMax - 1) * (accuracy - target)) / (1 - target) * spacingFactor;
    }
  } else {
    growthFactor = Math.max(r.growthMin, accuracy / target);
  }
  const unclampedHalfLife = state.halfLifeDays * growthFactor;
  const halfLifeDays = clamp(unclampedHalfLife, r.halfLifeMinDays, r.halfLifeMaxDays);

  const reasons: RetentionReason[] = [];
  if (state.cumulativeWeight === 0) {
    reasons.push({ code: 'RET_FIRST_EVIDENCE', values: { p: accuracy } });
  }
  if (input.status === 'exited') {
    reasons.push({ code: 'RET_MANUAL_REVISION_EVIDENCE', values: {} });
  }
  if (accuracy === target) {
    reasons.push({ code: 'RET_HELD', values: { p: accuracy } });
  } else if (accuracy > target) {
    if (spacingFactor === null) {
      reasons.push({ code: 'RET_SAME_DAY_NO_GROWTH', values: { p: accuracy } });
    } else {
      reasons.push({
        code: 'RET_STRENGTHENED',
        values: { p: accuracy, halfLifeBeforeDays: state.halfLifeDays, halfLifeAfterDays: halfLifeDays },
      });
      if (spacingFactor > 1) {
        reasons.push({ code: 'RET_STRENGTHENED_AFTER_DELAY', values: { elapsedDays } });
      } else if (spacingFactor < 1) {
        reasons.push({ code: 'RET_EARLY_REVIEW_REDUCED_GAIN', values: { spacingFactor } });
      }
    }
  } else {
    reasons.push({ code: 'RET_WEAKENED', values: { p: accuracy } });
  }
  if (unclampedHalfLife > r.halfLifeMaxDays) {
    reasons.push({ code: 'RET_HALF_LIFE_CAPPED', values: { halfLifeDays } });
  } else if (unclampedHalfLife < r.halfLifeMinDays) {
    reasons.push({ code: 'RET_HALF_LIFE_FLOORED', values: { halfLifeDays } });
  }

  return {
    outcome: 'applied',
    state: {
      halfLifeDays,
      demonstratedRetention: nextD,
      cumulativeWeight: state.cumulativeWeight + weight,
      cumulativeCorrectWeight: state.cumulativeCorrectWeight + correctWeight,
      lastEvidenceOn: input.assessedOn,
    },
    evidence: { weight, correctWeight, accuracy, growthFactor, spacingFactor, elapsedDays },
    reasons,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * Predicted recall R = 2^(−(on − t_last)/H), evaluated per local date (D-01 §3 Step 5).
 * Internal to scheduling and selection; never displayed (D-01 Context). No core
 * calculation consumes it: the retention update (Steps 1–4) never reads R.
 *
 * Numerical floor (audit Q-22): the formula is evaluated as written. Only when it underflows
 * to exactly 0 (Δt/H beyond ≈ 1074) is the smallest positive double returned, so that
 * 0 < R ≤ 1 holds. Every representable result is returned unchanged.
 */
export function predictedRecall(state: RetentionState, on: LocalDate, params: ParameterSet): number {
  validateRetentionState(state, params.retention);
  const elapsedDays = daysBetween(state.lastEvidenceOn, on);
  if (elapsedDays < 0) {
    throw new InvalidInputError(`on (${on}) is before the last evidence date (${state.lastEvidenceOn})`);
  }
  const recall = 2 ** (-elapsedDays / state.halfLifeDays);
  return recall > 0 ? recall : Number.MIN_VALUE;
}
