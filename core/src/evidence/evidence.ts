/**
 * D-23 — Evidence application order, exit transition and retention cycles.
 *
 * One assessment event for one LU is applied in a fixed order (D-23 §2):
 *   0. validation;  1. D-01 retention;  2. D-03 mastery;  3. D-02 scheduling, with the exit transition
 *   applied on the same event when D-03 reports exit (post-milestone audit F1).
 * The scheduled interval I_sched comes from the persisted schedule, never reconstructed (audit Q-28).
 * Re-entry after exit is a separate, explicit, student-confirmed transition (audit Q-29, D-23 §3).
 * Rules served: EXIT-01…04, SCH-01…07, MAS-02…04, RET-01, CAD-03, A-07; product invariants 5 and 6.
 */
import { InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import {
  applyMasteryEvidence,
  createMasteryState,
  validateMasteryState,
  type MasteryResponse,
  type MasteryState,
  type MasteryUpdate,
} from '../mastery/mastery.ts';
import type { ParameterSet } from '../parameters.ts';
import {
  applyRetentionEvidence,
  validateRetentionState,
  type AttemptKind,
  type RetentionResponse,
  type RetentionState,
  type RetentionUpdate,
} from '../retention/retention.ts';
import {
  applyAssessmentToSchedule,
  createRevisionSchedule,
  validateRevisionSchedule,
  type RevisionSchedule,
  type ScheduleReason,
  type ScheduleUpdate,
} from '../scheduling/interval.ts';
import { assertLocalDate, daysBetween, type LocalDate } from '../time/local-date.ts';

/** The derived state of one user × LU that the core reads and returns as a unit. */
export interface LuState {
  readonly retention: RetentionState;
  readonly mastery: MasteryState;
  /** The schedule's status is the LU's status (`active` / `exited` / `inactive`). */
  readonly schedule: RevisionSchedule;
}

/** One answered response mapped to the LU, carrying what D-01 and D-03 each need. */
export interface LuEvidenceResponse extends RetentionResponse, MasteryResponse {}

/** One assessment event (one attempt × one LU). */
export interface LuEvidenceInput {
  readonly state: LuState;
  readonly attemptKind: AttemptKind;
  /** Answered responses only; unanswered questions produce no evidence (CMP-05, EXT-04). */
  readonly responses: readonly LuEvidenceResponse[];
  /** The attempt's local date (injected). */
  readonly assessedOn: LocalDate;
  /** Optional confidence normalized to [0,1] (D-02 §1); null when absent. */
  readonly confidence: number | null;
  /** Exam attempt date, only for SCH_BEYOND_ATTEMPT_DATE (D-12 deferred). */
  readonly examAttemptOn: LocalDate | null;
}

export interface LuEvidenceResult {
  readonly state: LuState;
  readonly retention: RetentionUpdate;
  readonly mastery: MasteryUpdate;
  /**
   * null when D-02 has nothing to compute because D-01 applied no evidence (baseline, or an exited
   * LU outside manual revision). The schedule is then unchanged.
   */
  readonly schedule: ScheduleUpdate | null;
  /** EXIT-01 was met on this event; the returned schedule is exited with no due date (F1). */
  readonly exited: boolean;
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

function validateLuState(state: LuState, params: ParameterSet): void {
  validateRetentionState(state.retention, params.retention);
  validateMasteryState(state.mastery, params.mastery);
  validateRevisionSchedule(state.schedule);
}

/**
 * Applies one assessment event to one LU in the D-23 §2 order: D-01 → D-03 → D-02.
 *
 * - D-01 receives I_sched from the schedule (audit Q-28); an exited LU has none (B = 1.0, Q-20).
 * - D-03 receives D before and after from D-01, and the anchor and status from the schedule.
 * - D-02 receives p and H' from D-01, and L4 attainment and exit from D-03. On an exiting event it
 *   applies C1 to that event: exited, no due date, no I_sched (F1). It never re-activates an exited LU.
 * - Inactive LUs and GDL attempts are deferred (SYL-03, D-07) and rejected rather than guessed.
 */
export function applyLuEvidence(input: LuEvidenceInput, params: ParameterSet): LuEvidenceResult {
  const { state } = input;
  validateLuState(state, params);
  assertLocalDate(input.assessedOn, 'assessedOn');
  const { schedule } = state;
  if (schedule.status === 'inactive') {
    throw new InvalidInputError('Evidence for an inactive LU is deferred (SYL-03, D-07); it is not applied');
  }
  if (input.attemptKind === 'gdl') {
    throw new InvalidInputError('GDL evidence handling is deferred (D-07); it is not applied');
  }
  if (daysBetween(schedule.anchorOn, input.assessedOn) < 0) {
    throw new InvalidInputError(`assessedOn (${input.assessedOn}) is before the cycle anchor (${schedule.anchorOn})`);
  }
  if (schedule.lastAssessedOn !== null && daysBetween(schedule.lastAssessedOn, input.assessedOn) < 0) {
    throw new InvalidInputError(`assessedOn (${input.assessedOn}) is before the last assessment (${schedule.lastAssessedOn})`);
  }

  // Step 1: D-01, with the persisted I_sched (null exactly when the LU is exited, Q-20).
  const retention = applyRetentionEvidence(
    {
      state: state.retention,
      status: schedule.status,
      attemptKind: input.attemptKind,
      responses: input.responses,
      assessedOn: input.assessedOn,
      scheduledIntervalDays: schedule.scheduledIntervalDays,
    },
    params,
  );

  // Step 2: D-03, with D before and after this event.
  const mastery = applyMasteryEvidence(
    {
      state: state.mastery,
      status: schedule.status,
      attemptKind: input.attemptKind,
      responses: input.responses,
      assessedOn: input.assessedOn,
      anchorOn: schedule.anchorOn,
      retentionBefore: state.retention.demonstratedRetention,
      retentionAfter: retention.state.demonstratedRetention,
    },
    params,
  );
  const exited = mastery.outcome === 'applied' && mastery.exited;

  // Step 3: D-02. Without D-01 evidence there is no p or H', so the schedule is unchanged.
  let scheduleUpdate: ScheduleUpdate | null = null;
  if (retention.outcome === 'applied') {
    scheduleUpdate = applyAssessmentToSchedule(
      {
        schedule,
        assessedOn: input.assessedOn,
        accuracy: retention.evidence.accuracy,
        updatedHalfLifeDays: retention.state.halfLifeDays,
        confidence: input.confidence,
        levelFourAttained: mastery.state.level === 4,
        exitedThisEvent: exited,
        examAttemptOn: input.examAttemptOn,
      },
      params,
    );
  } else if (exited) {
    // Unreachable by D-01/D-03 rules (baseline never clears L4; exited LUs never re-exit). Guarded so
    // an exit can never be returned with an active schedule (D-23 invariant 1).
    throw new InvalidInputError('An exit requires retention evidence on the same event');
  }
  const nextSchedule = scheduleUpdate?.schedule ?? schedule;

  return {
    state: { retention: retention.state, mastery: mastery.state, schedule: nextSchedule },
    retention,
    mastery,
    schedule: scheduleUpdate,
    exited,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}

/** A student-confirmed re-entry (A-07, EXIT-03/04). */
export interface ReentryInput {
  readonly state: LuState;
  /** The local date the student confirmed re-entry; it becomes the new cycle's Day 0. */
  readonly confirmedOn: LocalDate;
}

export interface ReentryResult {
  readonly state: LuState;
  readonly reasons: readonly ScheduleReason[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

/**
 * Re-entry after exit (audit Q-29, option A; D-23 §3): a fresh scheduling and mastery cycle that
 * keeps D-01's memory estimates.
 *
 * - Schedule: a new cycle anchored at `confirmedOn` (stage 0, due Day 1, I_sched = 1, cycle + 1).
 * - Mastery: the D-03 initial state (level 0, empty windows).
 * - Retention: unchanged — H, D, W_cum, C_cum and t_last are kept; nothing is backdated.
 *
 * Only an exited LU can re-enter, on or after its exit date, its last retention evidence and its
 * last mastery event. No recommendation is required, and none is computed here (audit Q-30; policy deferred as D-24).
 */
export function reenterRetentionCycle(input: ReentryInput, params: ParameterSet): ReentryResult {
  const { state, confirmedOn } = input;
  validateLuState(state, params);
  assertLocalDate(confirmedOn, 'confirmedOn');
  const { schedule } = state;
  if (schedule.status !== 'exited' || schedule.exitedOn === null) {
    throw new InvalidInputError(`Only an exited LU can re-enter; this LU is ${schedule.status}`);
  }
  const notBefore: readonly [string, LocalDate | null][] = [
    ['exit date', schedule.exitedOn],
    ['last retention evidence', state.retention.lastEvidenceOn],
    ['last mastery event', state.mastery.lastEventOn],
  ];
  for (const [label, date] of notBefore) {
    if (date !== null && daysBetween(date, confirmedOn) < 0) {
      throw new InvalidInputError(`Re-entry (${confirmedOn}) cannot precede the ${label} (${date})`);
    }
  }

  const created = createRevisionSchedule(confirmedOn, params, schedule.cycle + 1);
  return {
    state: { retention: state.retention, mastery: createMasteryState(), schedule: created.schedule },
    reasons: created.reasons,
    parameterSetVersion: params.version,
    engineVersion: ENGINE_VERSION,
  };
}
