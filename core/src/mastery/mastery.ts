/**
 * D-03 — Mastery progression and Level-4 exit.
 *
 * Per-level windows of first-time responses, Laplace-smoothed accuracy, minimum weighted
 * evidence, a retention gate, and hysteresis for regression. There is no distinct-days condition at
 * exam level: rule A4 was removed (audit Q-43).
 * Regression is evaluated before advancement, and a regressing event never advances (Q-10).
 * Rules served: DIF-03, DIF-04, MAS-01…04, EXIT-01…03, BASE-02/03, STR-01, CMP-04.
 */
import { InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { MasteryParameters, ParameterSet } from '../parameters.ts';
import type { AttemptKind } from '../retention/retention.ts';
import { addDays, assertLocalDate, daysBetween, type LocalDate } from '../time/local-date.ts';

/** Stored level: 0 = nothing demonstrated yet; "level ℓ attained" ⇔ ℓ ≤ level (D-03 §2). */
export type MasteryLevel = 0 | 1 | 2 | 3 | 4;

/** Question level ℓ(q) ∈ {1..4}. L3/L4 are the exam (PYQ) levels. */
export type QuestionLevel = 1 | 2 | 3 | 4;

export type QuestionSource = 'official_pyq' | 'trusted' | 'practice';

/** LU status as D-03 §1 uses it. */
export type MasteryStatus = 'active' | 'exited' | 'inactive';

/** One response mapped to the LU (D-03 §1). All responses of an event share its local date. */
export interface MasteryResponse {
  readonly level: QuestionLevel;
  readonly correct: boolean;
  readonly source: QuestionSource;
  /** Trusted question marked exam-equivalent (C-06). Only meaningful for `trusted`. */
  readonly examEquivalent: boolean;
  /** m: number of LUs the question maps to (integer ≥ 1). */
  readonly mappedLuCount: number;
  /** The student's first response to this question. Only first responses are mastery evidence (A-13). */
  readonly firstTime: boolean;
}

/** One counted first-time response in a level window. */
export interface MasteryWindowEntry {
  /** v (D-03 §3.1), in (0, 1]. */
  readonly weight: number;
  readonly correct: boolean;
  readonly on: LocalDate;
  readonly baseline: boolean;
}

/** Per user × LU mastery state (DOMAIN_MODEL MasteryState). */
export interface MasteryState {
  readonly level: MasteryLevel;
  /** The most recent N_WINDOW counted first-time responses per level, oldest first. */
  readonly windows: Readonly<Record<QuestionLevel, readonly MasteryWindowEntry[]>>;
  /** l4_cleared_at: date level 4 was (last) attained; null whenever level < 4. */
  readonly levelFourClearedOn: LocalDate | null;
  /** Date of the last applied event; events must not go back in time. */
  readonly lastEventOn: LocalDate | null;
  /**
   * Local date of the most recent level advancement in this cycle; null if none (Q-45). A later event on
   * the same local day never advances again. Reset to null by re-entry (createMasteryState).
   */
  readonly lastAdvancedOn: LocalDate | null;
}

/** One assessment event for one LU. */
export interface MasteryEvidenceInput {
  readonly state: MasteryState;
  readonly status: MasteryStatus;
  readonly attemptKind: AttemptKind;
  readonly responses: readonly MasteryResponse[];
  readonly assessedOn: LocalDate;
  /** Cycle anchor (Day 0), for the Day-21 exit minimum (E2). */
  readonly anchorOn: LocalDate;
  /** D before and after this event (D-01). null = not yet assessed. */
  readonly retentionBefore: number | null;
  readonly retentionAfter: number | null;
}

export type MasteryReasonCode =
  | 'MAS_LEVEL_ATTAINED'
  | 'MAS_ADVANCEMENT_CAPPED'
  | 'MAS_NEEDS_MORE_EVIDENCE'
  | 'MAS_RETENTION_GATE'
  | 'MAS_REGRESSED'
  | 'MAS_RETENTION_GATE_REGRESSED'
  | 'MAS_EXAM_EQUIVALENT_USED'
  | 'MAS_L4_CLEARED'
  | 'MAS_EXIT_WAITING_DAY21'
  | 'MAS_EXITED'
  | 'MAS_CONTENT_GAP_NO_EXAM_LEVEL';

export interface MasteryReason {
  readonly code: MasteryReasonCode;
  readonly values: Readonly<Record<string, number>>;
}

/** Window statistics for one level (D-03 §3.3). */
export interface LevelWindowStats {
  /** V_ℓ: weighted evidence in the window. */
  readonly weightedEvidence: number;
  /** acc_ℓ = (Σ v·c + 1) / (V_ℓ + 2). */
  readonly smoothedAccuracy: number;
  readonly containsBaseline: boolean;
}

export type MasteryRegression =
  | { readonly kind: 'window'; readonly level: QuestionLevel }
  | { readonly kind: 'retention_gate'; readonly retention: number };

export type MasteryUpdate =
  | {
      readonly outcome: 'applied';
      readonly state: MasteryState;
      readonly previousLevel: MasteryLevel;
      readonly regression: MasteryRegression | null;
      /** EXIT-01 met on this event (E1–E4). */
      readonly exited: boolean;
      readonly reasons: readonly MasteryReason[];
      readonly parameterSetVersion: string;
      readonly engineVersion: string;
    }
  | {
      readonly outcome: 'not_applied';
      /** An exited LU is frozen except for manual revision (EXIT-02, EXIT-03). */
      readonly cause: 'exited_frozen';
      readonly state: MasteryState;
      readonly reasons: readonly MasteryReason[];
      readonly parameterSetVersion: string;
      readonly engineVersion: string;
    };

const QUESTION_LEVELS: readonly QuestionLevel[] = [1, 2, 3, 4];
/** The next level up, which is also the selection target min(level + 1, 4) (D-03 §2). */
const NEXT_LEVEL: Readonly<Record<MasteryLevel, QuestionLevel>> = { 0: 1, 1: 2, 2: 3, 3: 4, 4: 4 };
const LEVEL_DOWN: Readonly<Record<MasteryLevel, MasteryLevel>> = { 0: 0, 1: 0, 2: 1, 3: 2, 4: 3 };

function isExamLevel(level: QuestionLevel): boolean {
  return level >= 3;
}

/** N_MIN[ℓ] for A1. */
function minEvidenceFor(level: QuestionLevel, params: MasteryParameters): number {
  const [l1, l2, l3, l4] = params.minWeightedEvidence;
  switch (level) {
    case 1:
      return l1;
    case 2:
      return l2;
    case 3:
      return l3;
    case 4:
      return l4;
  }
}

function assertUnitIntervalOrNull(value: number | null, name: string): void {
  if (value !== null && (!Number.isFinite(value) || value < 0 || value > 1)) {
    throw new InvalidInputError(`${name} must be in [0, 1] or null, got ${value}`);
  }
}

/** Initial state: level 0, empty windows (D-03 §5 "No evidence"). */
export function createMasteryState(): MasteryState {
  return { level: 0, windows: { 1: [], 2: [], 3: [], 4: [] }, levelFourClearedOn: null, lastEventOn: null, lastAdvancedOn: null };
}

/** Validates a state's internal consistency. */
export function validateMasteryState(state: MasteryState, params: MasteryParameters): void {
  if (![0, 1, 2, 3, 4].includes(state.level)) {
    throw new InvalidInputError(`level must be 0..4, got ${state.level}`);
  }
  if ((state.level === 4) !== (state.levelFourClearedOn !== null)) {
    throw new InvalidInputError('levelFourClearedOn must be set exactly when level is 4');
  }
  if (state.levelFourClearedOn !== null) assertLocalDate(state.levelFourClearedOn, 'levelFourClearedOn');
  if (state.lastEventOn !== null) assertLocalDate(state.lastEventOn, 'lastEventOn');
  if (state.lastAdvancedOn !== null) {
    assertLocalDate(state.lastAdvancedOn, 'lastAdvancedOn');
    if (state.lastEventOn === null || daysBetween(state.lastAdvancedOn, state.lastEventOn) < 0) {
      throw new InvalidInputError('lastAdvancedOn must be on or before the last event');
    }
  }
  for (const level of QUESTION_LEVELS) {
    const window = state.windows[level];
    if (window.length > params.windowSize) {
      throw new InvalidInputError(`Level-${level} window holds more than N_WINDOW = ${params.windowSize} entries`);
    }
    for (const entry of window) {
      if (!Number.isFinite(entry.weight) || entry.weight <= 0 || entry.weight > 1) {
        throw new InvalidInputError(`Window weight must be in (0, 1], got ${entry.weight}`);
      }
      if (level === 4 && entry.baseline) {
        throw new InvalidInputError('Baseline responses never enter the L4 window (BASE-03)');
      }
      assertLocalDate(entry.on, `level-${level} window date`);
    }
  }
}

function validateResponse(response: MasteryResponse): void {
  if (!QUESTION_LEVELS.includes(response.level)) {
    throw new InvalidInputError(`Question level must be 1..4, got ${response.level}`);
  }
  if (!Number.isSafeInteger(response.mappedLuCount) || response.mappedLuCount < 1) {
    throw new InvalidInputError(`mappedLuCount must be an integer ≥ 1, got ${response.mappedLuCount}`);
  }
  if (response.source === 'official_pyq' && !isExamLevel(response.level)) {
    throw new InvalidInputError('An official PYQ is always level 3 or 4 (D-03 §4)');
  }
  if (response.examEquivalent && response.source !== 'trusted') {
    throw new InvalidInputError('Only trusted questions can be exam-equivalent (C-06)');
  }
}

/**
 * Source factor s(ℓ, source) (D-03 §3.1), or null when the source is not eligible at ℓ:
 * L1/L2 accept trusted and practice; L3/L4 accept official PYQs (1.0) and trusted
 * exam-equivalent questions (SRC_EXAM_EQUIV). Ineligible responses produce no evidence.
 */
function sourceFactor(response: MasteryResponse, params: MasteryParameters): number | null {
  if (!isExamLevel(response.level)) {
    return 1;
  }
  if (response.source === 'official_pyq') {
    return 1;
  }
  if (response.source === 'trusted' && response.examEquivalent) {
    return params.examEquivalentWeight;
  }
  return null;
}

/**
 * Evidence weight v = (1/m) × s × (baseline ? BASELINE_EVIDENCE_WEIGHT : 1), or null when
 * the response is not mastery evidence: a repeat (A-13), an ineligible source, or baseline
 * evidence at L4 ("never toward L4", D-03 §3.1, BASE-03).
 */
export function masteryEvidenceWeight(
  response: MasteryResponse,
  baseline: boolean,
  params: MasteryParameters,
): number | null {
  validateResponse(response);
  if (!response.firstTime || (baseline && response.level === 4)) {
    return null;
  }
  const s = sourceFactor(response, params);
  if (s === null) {
    return null;
  }
  return (s * (baseline ? params.baselineEvidenceWeight : 1)) / response.mappedLuCount;
}

/** V_ℓ and acc_ℓ for one window (D-03 §3.3). */
export function levelWindowStats(window: readonly MasteryWindowEntry[]): LevelWindowStats {
  let weightedEvidence = 0;
  let weightedCorrect = 0;
  let containsBaseline = false;
  for (const entry of window) {
    weightedEvidence += entry.weight;
    if (entry.correct) {
      weightedCorrect += entry.weight;
    }
    containsBaseline ||= entry.baseline;
  }
  return {
    weightedEvidence,
    smoothedAccuracy: (weightedCorrect + 1) / (weightedEvidence + 2),
    containsBaseline,
  };
}

/** Which of A1–A3 and A5 hold for level ℓ (A4 was removed, Q-43; A6 is a property of the event, checked separately). */
interface AttainmentCheck {
  readonly enoughEvidence: boolean; // A1
  readonly accurate: boolean; // A2
  readonly retentionGate: boolean; // A3
  readonly noBaselineAtL4: boolean; // A5
  readonly stats: LevelWindowStats;
}

function checkAttainment(
  level: QuestionLevel,
  window: readonly MasteryWindowEntry[],
  retention: number | null,
  params: MasteryParameters,
): AttainmentCheck {
  const stats = levelWindowStats(window);
  return {
    enoughEvidence: stats.weightedEvidence >= minEvidenceFor(level, params),
    accurate: stats.smoothedAccuracy >= params.attainThreshold,
    retentionGate: retention !== null && retention >= params.attainThreshold,
    noBaselineAtL4: level !== 4 || !stats.containsBaseline,
    stats,
  };
}

function attained(check: AttainmentCheck): boolean {
  return check.enoughEvidence && check.accurate && check.retentionGate && check.noBaselineAtL4;
}

/**
 * Applies one assessment event to an LU's mastery state (D-03 §3.1–§3.5).
 *
 * Order: windows are updated with the event's counted first-time responses; regression
 * (§3.4) is evaluated against the post-event windows and D; advancement (§3.3) runs only
 * if regression did not fire; then exit (E1–E4) is evaluated.
 */
export function applyMasteryEvidence(input: MasteryEvidenceInput, params: ParameterSet): MasteryUpdate {
  const mp = params.mastery;
  const { state } = input;
  validateMasteryState(state, mp);
  assertLocalDate(input.assessedOn, 'assessedOn');
  assertLocalDate(input.anchorOn, 'anchorOn');
  if (input.responses.length === 0) {
    throw new InvalidInputError('An evidence event needs at least one response');
  }
  for (const response of input.responses) {
    validateResponse(response);
  }
  assertUnitIntervalOrNull(input.retentionBefore, 'retentionBefore');
  assertUnitIntervalOrNull(input.retentionAfter, 'retentionAfter');
  if (input.retentionBefore !== null && input.retentionAfter === null) {
    throw new InvalidInputError('Demonstrated retention cannot become undefined once it exists');
  }
  if (state.lastEventOn !== null && daysBetween(state.lastEventOn, input.assessedOn) < 0) {
    throw new InvalidInputError(`assessedOn (${input.assessedOn}) is before the last event (${state.lastEventOn})`);
  }

  // EXIT-02: an exited LU is frozen; only manual revision updates it (EXIT-03).
  if (input.status === 'exited' && input.attemptKind !== 'manual_revision') {
    return { outcome: 'not_applied', cause: 'exited_frozen', state, reasons: [], parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
  }

  // §3.1 / §3.3: add this event's counted first-time responses to the level windows.
  const baseline = input.attemptKind === 'baseline';
  const windows: Record<QuestionLevel, MasteryWindowEntry[]> = {
    1: [...state.windows[1]],
    2: [...state.windows[2]],
    3: [...state.windows[3]],
    4: [...state.windows[4]],
  };
  const correctAt = new Set<QuestionLevel>();
  const incorrectAt = new Set<QuestionLevel>();
  let examEquivalentUsed = false;
  let eventL4Weight = 0;
  let eventL4Correct = 0;
  for (const response of input.responses) {
    const weight = masteryEvidenceWeight(response, baseline, mp);
    if (weight === null) {
      continue;
    }
    windows[response.level].push({ weight, correct: response.correct, on: input.assessedOn, baseline });
    (response.correct ? correctAt : incorrectAt).add(response.level);
    if (response.examEquivalent && isExamLevel(response.level)) {
      examEquivalentUsed = true;
    }
    if (response.level === 4) {
      eventL4Weight += weight;
      if (response.correct) {
        eventL4Correct += weight;
      }
    }
  }
  for (const level of QUESTION_LEVELS) {
    const window = windows[level];
    if (window.length > mp.windowSize) {
      window.splice(0, window.length - mp.windowSize);
    }
  }

  const reasons: MasteryReason[] = [];
  if (examEquivalentUsed) {
    reasons.push({ code: 'MAS_EXAM_EQUIVALENT_USED', values: {} });
  }
  const previousLevel = state.level;
  const retention = input.retentionAfter;

  // §3.4 regression, before advancement (Q-10). Window branch first; it takes precedence (Q-16).
  let regression: MasteryRegression | null = null;
  if (previousLevel >= 1) {
    for (const j of QUESTION_LEVELS) {
      if (j > previousLevel) {
        break;
      }
      if (!incorrectAt.has(j)) {
        continue; // a stale failing window never fires on its own (Q-10)
      }
      const stats = levelWindowStats(windows[j]);
      if (stats.weightedEvidence >= minEvidenceFor(j, mp) && stats.smoothedAccuracy < mp.regressThreshold) {
        regression = { kind: 'window', level: j };
        break;
      }
    }
    if (
      regression === null &&
      input.retentionBefore !== null &&
      retention !== null &&
      retention < input.retentionBefore &&
      retention < mp.regressThreshold
    ) {
      regression = { kind: 'retention_gate', retention };
    }
  }

  let level: MasteryLevel = previousLevel;
  if (regression !== null) {
    // L' = max(j − 1, L − 1) = L − 1, since j ≤ L: at most one level per event (MAS-03).
    level = LEVEL_DOWN[previousLevel];
    reasons.push(
      regression.kind === 'window'
        ? { code: 'MAS_REGRESSED', values: { level: regression.level, newLevel: level } }
        : { code: 'MAS_RETENTION_GATE_REGRESSED', values: { retention: regression.retention, newLevel: level } },
    );
  } else if (previousLevel < 4) {
    // §3.3 advancement: qualified = { ℓ > L : A1–A6 }, at most +1 per local day (decision B, Q-45).
    const qualified: QuestionLevel[] = [];
    for (const l of QUESTION_LEVELS) {
      if (l <= previousLevel || !correctAt.has(l)) {
        continue; // A6: only on an event with a correct first-time response at ℓ
      }
      if (attained(checkAttainment(l, windows[l], retention, mp))) {
        qualified.push(l);
      }
    }
    const highest = qualified.at(-1);
    const target = NEXT_LEVEL[previousLevel];
    if (highest !== undefined && state.lastAdvancedOn === input.assessedOn) {
      // Q-45: at most one level per LU per local day, across all of the day's events. The evidence stays in the windows.
      reasons.push({ code: 'MAS_ADVANCEMENT_CAPPED', values: { qualifiedLevel: highest, level } });
    } else if (highest !== undefined) {
      level = target;
      reasons.push({ code: 'MAS_LEVEL_ATTAINED', values: { level } });
      if (highest > level) {
        reasons.push({ code: 'MAS_ADVANCEMENT_CAPPED', values: { qualifiedLevel: highest, level } });
      }
    } else if (correctAt.has(target)) {
      // Diagnostics for the target level L + 1 when this event tried it (A6 holds) but it was not attained.
      const check = checkAttainment(target, windows[target], retention, mp);
      if (!check.enoughEvidence) {
        reasons.push({
          code: 'MAS_NEEDS_MORE_EVIDENCE',
          values: { level: target, missingWeight: minEvidenceFor(target, mp) - check.stats.weightedEvidence },
        });
      }
      if (!check.retentionGate) {
        reasons.push({ code: 'MAS_RETENTION_GATE', values: retention === null ? {} : { retention } });
      }
    }
  }

  // l4_cleared_at: kept while level stays 4, set when it is (re)attained, cleared below 4.
  let levelFourClearedOn: LocalDate | null = null;
  if (level === 4) {
    if (previousLevel === 4) {
      levelFourClearedOn = state.levelFourClearedOn;
    } else {
      levelFourClearedOn = input.assessedOn;
      reasons.push({ code: 'MAS_L4_CLEARED', values: {} });
    }
  }

  // §3.5 exit (EXIT-01): E1 cleared, E2 Day-21 minimum, E3 successful L4 check in this event, E4 active.
  let exited = false;
  if (level === 4 && input.status === 'active') {
    const dayTwentyOne = addDays(input.anchorOn, params.interval.minCycleDays);
    const pastDayTwentyOne = daysBetween(dayTwentyOne, input.assessedOn) >= 0;
    const l4Success = eventL4Weight > 0 && eventL4Correct / eventL4Weight >= mp.attainThreshold;
    if (pastDayTwentyOne && l4Success) {
      exited = true;
      reasons.push({ code: 'MAS_EXITED', values: {} });
    } else if (!pastDayTwentyOne) {
      reasons.push({ code: 'MAS_EXIT_WAITING_DAY21', values: {} });
    }
  }

  return {
    outcome: 'applied',
    state: {
      level,
      windows,
      levelFourClearedOn,
      lastEventOn: input.assessedOn,
      lastAdvancedOn: level > previousLevel ? input.assessedOn : state.lastAdvancedOn,
    },
    previousLevel,
    regression,
    exited,
    reasons,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * Mastery score for readiness, M = level / max(1, ℓ_avail), capped at 1 (D-03 §3.6).
 * `highestAvailableLevel` is ℓ_avail ∈ {0..4}: the highest level with any eligible question.
 * Below 3 the LU has no exam-level questions: a content gap, never a penalty (decision F).
 */
export function masteryScore(
  level: MasteryLevel,
  highestAvailableLevel: MasteryLevel,
): { readonly score: number; readonly reasons: readonly MasteryReason[] } {
  const score = Math.min(1, level / Math.max(1, highestAvailableLevel));
  const reasons: MasteryReason[] =
    highestAvailableLevel < 3 ? [{ code: 'MAS_CONTENT_GAP_NO_EXAM_LEVEL', values: { highestAvailableLevel } }] : [];
  return { score, reasons };
}

/** Target level for selection: min(level + 1, 4) (D-03 §2). Consolidation choices belong to selection. */
export function targetLevel(level: MasteryLevel): QuestionLevel {
  return NEXT_LEVEL[level];
}
