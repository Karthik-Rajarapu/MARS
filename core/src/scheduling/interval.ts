/**
 * D-02 — Adaptive revision interval.
 *
 * I = round_half_up(W_RAW × I_raw + W_ADAPT × I_adapt), then ordered constraints C1–C8.
 * Pure functions over local dates; whole days only (decision G).
 * Rules served: SCH-01…07, CONF-03, REC-01, STR-01, EXIT-01, CAD-03, LOG-04.
 */
import { InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ParameterSet } from '../parameters.ts';
import { addDays, assertLocalDate, daysBetween, minLocalDate, toDayNumber, type LocalDate } from '../time/local-date.ts';

/** Ladder stage s ∈ {0,1,2,3}; it indexes GAPS. */
export type LadderStage = 0 | 1 | 2 | 3;

/** active: in the retention cycle; exited: EXIT-01 met (C1); inactive: syllabus removal (C8). */
export type ScheduleStatus = 'active' | 'exited' | 'inactive';

/** Per user × LU revision schedule (DOMAIN_MODEL RevisionSchedule). */
export interface RevisionSchedule {
  /** Cycle anchor, Day 0 [A-01]. A confirmed re-entry starts a new cycle with a new anchor (D-23 §3). */
  readonly anchorOn: LocalDate;
  /** Cycle number: 1 for the first cycle, +1 per confirmed re-entry (D-23 §3). */
  readonly cycle: number;
  readonly stage: LadderStage;
  /** null exactly when the LU is exited or inactive (D-02 invariant 9). */
  readonly nextDueOn: LocalDate | null;
  /**
   * I_sched: the interval I computed at the last first-of-day interval-computing assessment of this
   * cycle, or 1 at cycle creation (audit Q-28, D-23 §1). C3, C6 and C7 move nextDueOn without
   * changing it. D-01 reads it from here. null exactly when nextDueOn is null (invariant 14).
   */
  readonly scheduledIntervalDays: number | null;
  /** Local date of the latest assessment applied in this cycle; decides "first of the local day". */
  readonly lastAssessedOn: LocalDate | null;
  readonly status: ScheduleStatus;
  /** Date of the event that exited the LU (D-23 §2); null unless status is `exited`. */
  readonly exitedOn: LocalDate | null;
}

export interface ScheduleAssessmentInput {
  readonly schedule: RevisionSchedule;
  /** Assessment local date (injected). */
  readonly assessedOn: LocalDate;
  /** p: the LU's weighted accuracy for this event (D-01). */
  readonly accuracy: number;
  /** H': the updated half-life (D-01). */
  readonly updatedHalfLifeDays: number;
  /** Optional confidence, normalized to [0,1] (D-02 §1); null when absent. */
  readonly confidence: number | null;
  /** D-03 reports L4 attained after this event (C6). */
  readonly levelFourAttained: boolean;
  /**
   * D-03 reports exit (EXIT-01, E1–E4) on this event. C1 then applies to this same event: the
   * schedule becomes exited with no due date and no I_sched (finding F1, D-23 §2).
   */
  readonly exitedThisEvent: boolean;
  /** Exam attempt date, used only to record SCH_BEYOND_ATTEMPT_DATE (D-12 deferred). */
  readonly examAttemptOn: LocalDate | null;
}

export type ScheduleReasonCode =
  | 'SCH_FIRST_REVIEW_DAY1'
  | 'SCH_LADDER_STEP'
  | 'SCH_ADAPTIVE_LONGER'
  | 'SCH_ADAPTIVE_SHORTER'
  | 'SCH_LADDER_RESET'
  | 'SCH_RECOVERY_NEXT_DAY'
  | 'SCH_CONFIDENCE_MISMATCH'
  | 'SCH_DELAY_SHIFTED'
  | 'SCH_DAY0_KEEPS_DAY1'
  | 'SCH_SAME_DAY_ONLY_SHORTEN'
  | 'SCH_CALIBRATION_CHECKPOINT'
  | 'SCH_EXIT_CONFIRMATION'
  | 'SCH_RELEARN_LOGGED'
  | 'SCH_INTERVAL_CAPPED'
  | 'SCH_BEYOND_ATTEMPT_DATE';

export interface ScheduleReason {
  readonly code: ScheduleReasonCode;
  readonly values: Readonly<Record<string, number>>;
}

/** The interval computation for one assessment event (D-02 §2, §3). */
export interface IntervalComputation {
  readonly rawIntervalDays: number;
  readonly adaptiveIntervalDays: number;
  readonly blendedIntervalDays: number;
  readonly recallTarget: number;
  readonly overconfident: boolean;
  /** I after constraints C4, C5 and C5a: an integer in [1, I_MAX]. */
  readonly intervalDays: number;
}

export interface ScheduleUpdate {
  readonly schedule: RevisionSchedule;
  /** null when no interval is computed (C1 exited/inactive or exiting now, C2 Day-0 evidence). */
  readonly computation: IntervalComputation | null;
  readonly reasons: readonly ScheduleReason[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

const LADDER_STAGES: readonly LadderStage[] = [0, 1, 2, 3];
const NEXT_STAGE: Readonly<Record<LadderStage, LadderStage>> = { 0: 1, 1: 2, 2: 3, 3: 3 };

function assertUnitInterval(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new InvalidInputError(`${name} must be a finite number in [0, 1], got ${value}`);
  }
}

/** round_half_up for non-negative values (D-02 §3.3). */
function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

function laterThan(a: LocalDate, b: LocalDate): boolean {
  return toDayNumber(a) > toDayNumber(b);
}

/** Maps a confidence scale linearly onto [0,1] (D-02 §4: on 1–5, 1 → 0 and 5 → 1). */
export function normalizeConfidence(value: number, scaleMin: number, scaleMax: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(scaleMin) || !Number.isFinite(scaleMax) || scaleMax <= scaleMin) {
    throw new InvalidInputError('Confidence scale bounds must be finite with scaleMax > scaleMin');
  }
  if (value < scaleMin || value > scaleMax) {
    throw new InvalidInputError(`Confidence ${value} is outside its scale [${scaleMin}, ${scaleMax}]`);
  }
  return (value - scaleMin) / (scaleMax - scaleMin);
}

/** Validates the schedule's internal consistency, including its dates at runtime (audit F3). */
export function validateRevisionSchedule(schedule: RevisionSchedule): void {
  assertLocalDate(schedule.anchorOn, 'anchorOn');
  if (!Number.isSafeInteger(schedule.cycle) || schedule.cycle < 1) {
    throw new InvalidInputError(`cycle must be an integer ≥ 1, got ${schedule.cycle}`);
  }
  if (!(LADDER_STAGES as readonly number[]).includes(schedule.stage)) {
    throw new InvalidInputError(`stage must be 0..3, got ${schedule.stage}`);
  }
  if (schedule.status === 'active') {
    if (schedule.nextDueOn === null) {
      throw new InvalidInputError('An active schedule must have a next due date');
    }
    assertLocalDate(schedule.nextDueOn, 'nextDueOn');
    const interval = schedule.scheduledIntervalDays;
    if (interval === null || !Number.isSafeInteger(interval) || interval < 1) {
      throw new InvalidInputError(`An active schedule needs scheduledIntervalDays as an integer ≥ 1, got ${interval}`);
    }
  } else {
    if (schedule.nextDueOn !== null) {
      throw new InvalidInputError(`A ${schedule.status} LU has no due date (D-02 invariant 9)`);
    }
    if (schedule.scheduledIntervalDays !== null) {
      throw new InvalidInputError(`A ${schedule.status} LU has no scheduled interval (D-02 invariant 14)`);
    }
  }
  if ((schedule.status === 'exited') !== (schedule.exitedOn !== null)) {
    throw new InvalidInputError('exitedOn must be set exactly when the schedule is exited');
  }
  if (schedule.exitedOn !== null && daysBetween(schedule.anchorOn, schedule.exitedOn) < 0) {
    throw new InvalidInputError('exitedOn is before the cycle anchor');
  }
  if (schedule.lastAssessedOn !== null && daysBetween(schedule.anchorOn, schedule.lastAssessedOn) < 0) {
    throw new InvalidInputError('lastAssessedOn is before the cycle anchor');
  }
}

/**
 * A new cycle: stage 0, due on Day 1 whatever the self-report, I_sched = GAPS[0] (D-02 §3.1, §5;
 * audit Q-28). Used for a newly logged LU (cycle 1) and, through re-entry, for later cycles (D-23 §3).
 */
export function createRevisionSchedule(anchorOn: LocalDate, params: ParameterSet, cycle = 1): ScheduleUpdate {
  if (!Number.isSafeInteger(cycle) || cycle < 1) {
    throw new InvalidInputError(`cycle must be an integer ≥ 1, got ${cycle}`);
  }
  const firstGap = params.interval.ladderGapsDays[0];
  return {
    schedule: {
      anchorOn,
      cycle,
      stage: 0,
      nextDueOn: addDays(anchorOn, firstGap),
      scheduledIntervalDays: firstGap,
      lastAssessedOn: null,
      status: 'active',
      exitedOn: null,
    },
    computation: null,
    reasons: [{ code: 'SCH_FIRST_REVIEW_DAY1', values: {} }],
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * Applies one assessment event to an LU's schedule (D-02 §3.1–§3.4, constraints C1–C6).
 * The accuracy and updated half-life come from D-01 for the same event.
 */
export function applyAssessmentToSchedule(input: ScheduleAssessmentInput, params: ParameterSet): ScheduleUpdate {
  const ip = params.interval;
  const rp = params.retention;
  const { schedule } = input;
  validateRevisionSchedule(schedule);
  assertUnitInterval(input.accuracy, 'accuracy');
  if (input.confidence !== null) {
    assertUnitInterval(input.confidence, 'confidence');
  }
  const h = input.updatedHalfLifeDays;
  if (!Number.isFinite(h) || h < rp.halfLifeMinDays || h > rp.halfLifeMaxDays) {
    throw new InvalidInputError(
      `updatedHalfLifeDays must be in [${rp.halfLifeMinDays}, ${rp.halfLifeMaxDays}], got ${h}`,
    );
  }
  const offset = daysBetween(schedule.anchorOn, input.assessedOn);
  if (offset < 0) {
    throw new InvalidInputError(`assessedOn (${input.assessedOn}) is before the cycle anchor (${schedule.anchorOn})`);
  }
  if (schedule.lastAssessedOn !== null && daysBetween(schedule.lastAssessedOn, input.assessedOn) < 0) {
    throw new InvalidInputError(`assessedOn (${input.assessedOn}) is before the last assessment (${schedule.lastAssessedOn})`);
  }

  if (input.exitedThisEvent) {
    // D-03 can only exit an active LU at level 4 on or after Day 21 (E1, E2, E4; D-23 §2).
    if (schedule.status !== 'active') {
      throw new InvalidInputError(`A ${schedule.status} LU cannot exit (D-03 E4)`);
    }
    if (!input.levelFourAttained) {
      throw new InvalidInputError('An exit requires L4 attained (D-03 E1)');
    }
    if (offset < ip.minCycleDays) {
      throw new InvalidInputError(`An exit before Day ${ip.minCycleDays} is impossible (EXIT-01, D-03 E2)`);
    }
  }

  // C1: an exited (or inactive, invariant 9) LU has no due date. Stop.
  if (schedule.status !== 'active' || schedule.nextDueOn === null) {
    return { schedule, computation: null, reasons: [], parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
  }
  // C1 on the exiting event itself: exited, no due date, no I_sched, no interval (F1, D-23 §2).
  if (input.exitedThisEvent) {
    return {
      schedule: {
        ...schedule,
        status: 'exited',
        nextDueOn: null,
        scheduledIntervalDays: null,
        lastAssessedOn: input.assessedOn,
        exitedOn: input.assessedOn,
      },
      computation: null,
      reasons: [],
      parameterSetVersion: params.version,
      engineVersion: ENGINE_VERSION,
    };
  }
  const existingDue = schedule.nextDueOn;

  // C2: Day-0 evidence updates D-01 only. next_due stays Day 1; stage unchanged (CAD-03).
  if (offset === 0) {
    return {
      schedule: { ...schedule, lastAssessedOn: input.assessedOn },
      computation: null,
      reasons: [{ code: 'SCH_DAY0_KEEPS_DAY1', values: {} }],
      parameterSetVersion: params.version,
      engineVersion: ENGINE_VERSION,
    };
  }

  const firstOfDay = schedule.lastAssessedOn !== input.assessedOn;
  // The raw ladder's pass line is QUALIFYING_SCORE (D-02 §3.1, §13).
  const passed = input.accuracy >= params.assessment.qualifyingScore;
  const reasons: ScheduleReason[] = [];

  // §3.1 stage machine. The first assessment of the local day may advance one step. A same-day
  // non-first assessment never advances (C3). p < 0.35 resets to 0 on any event (invariant 4, audit Q-21).
  let stage: LadderStage;
  if (!passed) {
    stage = 0;
  } else {
    stage = firstOfDay ? NEXT_STAGE[schedule.stage] : schedule.stage;
  }
  const rawIntervalDays = ip.ladderGapsDays[stage];

  // §3.2 adaptive component, with the stricter target when overconfident (CONF-03).
  const overconfident = input.confidence !== null && input.confidence - input.accuracy >= ip.confidenceGap;
  const recallTarget = overconfident ? ip.overconfidentRecallTarget : rp.recallTarget;
  const adaptiveIntervalDays = h * Math.log2(1 / recallTarget);

  // §3.3 blend.
  const blendedIntervalDays = ip.weightRaw * rawIntervalDays + ip.weightAdaptive * adaptiveIntervalDays;
  const roundedBlend = roundHalfUp(blendedIntervalDays);
  let intervalDays = roundedBlend;

  // C4 recovery.
  if (!passed) {
    intervalDays = 1;
  }
  // C5 floor / ceiling.
  if (intervalDays > ip.intervalMaxDays) {
    reasons.push({ code: 'SCH_INTERVAL_CAPPED', values: { intervalDays: ip.intervalMaxDays } });
  }
  intervalDays = Math.min(ip.intervalMaxDays, Math.max(ip.intervalMinDays, intervalDays));
  // C5a calibration checkpoint ceiling: next uncovered checkpoint k > today's offset.
  if (ip.calibrationMode) {
    let nextCheckpoint: number | null = null;
    for (const checkpoint of ip.checkpointDays) {
      if (checkpoint > offset && (nextCheckpoint === null || checkpoint < nextCheckpoint)) {
        nextCheckpoint = checkpoint;
      }
    }
    if (nextCheckpoint !== null) {
      const ceiling = nextCheckpoint - offset;
      if (intervalDays > ceiling) {
        reasons.push({
          code: 'SCH_CALIBRATION_CHECKPOINT',
          values: { checkpointDay: nextCheckpoint, intervalBeforeCeilingDays: intervalDays },
        });
        intervalDays = ceiling;
      }
    }
  }

  // Next due date: first-of-day evidence sets it; same-day evidence can only pull it earlier (C3).
  const candidate = addDays(input.assessedOn, intervalDays);
  let nextDueOn = firstOfDay ? candidate : minLocalDate(existingDue, candidate);

  // C6 exit confirmation: not postponed past Day 21 once L4 is attained.
  const dayTwentyOne = addDays(schedule.anchorOn, ip.minCycleDays);
  if (input.levelFourAttained && offset < ip.minCycleDays && laterThan(nextDueOn, dayTwentyOne)) {
    nextDueOn = dayTwentyOne;
    reasons.push({ code: 'SCH_EXIT_CONFIRMATION', values: {} });
  }

  if (firstOfDay) {
    const lateDays = daysBetween(existingDue, input.assessedOn);
    if (lateDays > 0) {
      reasons.push({ code: 'SCH_DELAY_SHIFTED', values: { lateDays } });
    }
    reasons.push(
      passed
        ? { code: 'SCH_LADDER_STEP', values: { stage, intervalDays } }
        : { code: 'SCH_LADDER_RESET', values: { p: input.accuracy } },
    );
  } else {
    reasons.push({ code: 'SCH_SAME_DAY_ONLY_SHORTEN', values: {} });
    if (!passed) {
      reasons.push({ code: 'SCH_LADDER_RESET', values: { p: input.accuracy } });
    }
  }
  if (!passed) {
    reasons.push({ code: 'SCH_RECOVERY_NEXT_DAY', values: {} });
  } else if (roundedBlend !== rawIntervalDays) {
    reasons.push({
      code: roundedBlend > rawIntervalDays ? 'SCH_ADAPTIVE_LONGER' : 'SCH_ADAPTIVE_SHORTER',
      values: { p: input.accuracy, rawIntervalDays, intervalDays: roundedBlend },
    });
  }
  if (overconfident && input.confidence !== null) {
    reasons.push({ code: 'SCH_CONFIDENCE_MISMATCH', values: { confidence: input.confidence, p: input.accuracy } });
  }
  if (input.examAttemptOn !== null && laterThan(nextDueOn, input.examAttemptOn)) {
    reasons.push({ code: 'SCH_BEYOND_ATTEMPT_DATE', values: {} });
  }

  // I_sched (audit Q-28): set by a first-of-day interval-computing event; C3 keeps it, and C6
  // changed only the date above, never the computed interval.
  const scheduledIntervalDays = firstOfDay ? intervalDays : schedule.scheduledIntervalDays;

  return {
    schedule: { ...schedule, stage, nextDueOn, scheduledIntervalDays, lastAssessedOn: input.assessedOn },
    computation: { rawIntervalDays, adaptiveIntervalDays, blendedIntervalDays, recallTarget, overconfident, intervalDays },
    reasons,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/**
 * C7: re-logged learning on an existing LU (a non-assessment event). It can only pull
 * next_due earlier, to the day after the log. H, D and the stage are unchanged (LOG-04).
 * Exited and inactive LUs keep having no due date (invariant 9).
 */
export function applyRelearnToSchedule(schedule: RevisionSchedule, loggedOn: LocalDate, params: ParameterSet): ScheduleUpdate {
  validateRevisionSchedule(schedule);
  if (daysBetween(schedule.anchorOn, loggedOn) < 0) {
    throw new InvalidInputError(`loggedOn (${loggedOn}) is before the cycle anchor (${schedule.anchorOn})`);
  }
  if (schedule.status !== 'active' || schedule.nextDueOn === null) {
    return { schedule, computation: null, reasons: [], parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
  }
  return {
    schedule: { ...schedule, nextDueOn: minLocalDate(schedule.nextDueOn, addDays(loggedOn, 1)) },
    computation: null,
    reasons: [{ code: 'SCH_RELEARN_LOGGED', values: {} }],
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/** C8: an LU mapped only to removed topics becomes inactive, with no due date (SYL-03). */
export function applySyllabusRemovalToSchedule(schedule: RevisionSchedule, params: ParameterSet): ScheduleUpdate {
  validateRevisionSchedule(schedule);
  return {
    schedule: { ...schedule, status: 'inactive', nextDueOn: null, scheduledIntervalDays: null, exitedOn: null },
    computation: null,
    reasons: [],
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/** overdue_days = max(0, now − next_due); null when the LU has no due date (D-02 §2). */
export function overdueDays(schedule: RevisionSchedule, on: LocalDate): number | null {
  validateRevisionSchedule(schedule);
  if (schedule.nextDueOn === null) {
    return null;
  }
  return Math.max(0, daysBetween(schedule.nextDueOn, on));
}
