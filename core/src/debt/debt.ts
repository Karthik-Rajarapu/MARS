/**
 * Revision debt and the logging lock (FUNCTIONAL_SPEC §7, DEBT-01…09; audit C-09, C-10, A-05, A-15, Q-13).
 *
 * - One debt item = one unfinished required assessment: a local day that closes with a required
 *   assessment and no qualifying attempt resolving it (DEBT-01). The item keeps its due LUs (DEBT-02).
 * - A qualifying attempt clears exactly the target it was issued for, never an inferred one (DEBT-03, A-15).
 * - Lock: engages on the increment that makes the count ≥ DEBT_LOCK_THRESHOLD; released by one
 *   qualifying attempt of an unlock-capable kind that resolves a required assessment or a debt item;
 *   re-engages on the next increment while the count is still ≥ the threshold (DEBT-04, DEBT-05, C-10, Q-13).
 * - The lock blocks only new Exam Prep logging (DEBT-08, LOG-05). GDL never creates debt or locks (DEBT-09).
 * Pure functions: state + facts + parameters + local dates in, state + transitions out.
 */
import { validateAttemptScore, type AttemptScore } from '../assessment/assessment.ts';
import { InvalidInputError } from '../errors.ts';
import { ENGINE_VERSION } from '../version.ts';
import type { ParameterSet } from '../parameters.ts';
import type { AttemptKind } from '../retention/retention.ts';
import type { RevisionSchedule } from '../scheduling/interval.ts';
import { addDays, assertLocalDate, daysBetween, type LocalDate } from '../time/local-date.ts';

/** One unfinished required assessment (DEBT-01), identified by the local day it was required on. */
export interface DebtItem {
  readonly requiredOn: LocalDate;
  /** The due LUs it represented; they carry forward into selection (DEBT-02, SCH-03). */
  readonly dueLuIds: readonly string[];
}

/** RevisionDebt (DOMAIN_MODEL): per user, Exam Prep only. */
export interface DebtState {
  /** Outstanding items, oldest first. The count is `items.length`. */
  readonly items: readonly DebtItem[];
  readonly locked: boolean;
  /** The last closed local day; attempts and closures concern later days only. */
  readonly lastClosedOn: LocalDate | null;
  /** The open day whose required assessment a qualifying attempt has already resolved, if any. */
  readonly requiredResolvedOn: LocalDate | null;
}

/** What a quiz was issued for (A-15). The core resolves exactly this target. */
export type AttemptTarget =
  | { readonly kind: 'required_assessment' } // the required assessment of the attempt's own day
  | { readonly kind: 'debt_item'; readonly requiredOn: LocalDate };

export interface DebtAttempt {
  readonly kind: AttemptKind;
  /** The attempt's local date (an open, not yet closed day). */
  readonly on: LocalDate;
  readonly issuedFor: AttemptTarget | null;
  /** The CMP scoring result; `qualifying` is re-checked against the score. */
  readonly score: AttemptScore;
}

/** The day's required assessment (DEBT-01), or null when no Exam Prep assessment was due. */
export interface RequiredAssessment {
  readonly dueLuIds: readonly string[];
}

export type DebtTransition =
  | { readonly kind: 'required_assessment_resolved'; readonly on: LocalDate }
  | { readonly kind: 'debt_item_created'; readonly requiredOn: LocalDate }
  | { readonly kind: 'debt_item_cleared'; readonly requiredOn: LocalDate }
  /** Domain event DebtLockEngaged (TECHNICAL_ARCHITECTURE §4). */
  | { readonly kind: 'lock_engaged' }
  /** Domain event DebtLockReleased. */
  | { readonly kind: 'lock_released' };

/** Why an attempt changed nothing. */
export type DebtNoEffectCause =
  | 'gdl' // DEBT-09
  | 'not_unlock_capable' // extension, baseline, post-log, manual revision (DEBT-05, EXT-05)
  | 'not_qualifying' // below QUALIFYING_SCORE or abandoned (CMP-03, CMP-05)
  | 'no_target' // a primary or retry not issued for any required assessment or item
  | 'already_resolved' // the day's required assessment was already resolved
  | 'target_not_outstanding'; // the targeted item is no longer outstanding; nothing else is inferred

export interface DebtUpdate {
  readonly state: DebtState;
  /** null when the update changed the state; otherwise why it did not. */
  readonly noEffect: DebtNoEffectCause | null;
  readonly transitions: readonly DebtTransition[];
  readonly parameterSetVersion: string;
  readonly engineVersion: string;
}

/** Kinds that can resolve a required assessment or debt item, and so unlock (DEBT-05, Q-13). */
const TARGETS_BY_KIND: Readonly<Record<AttemptKind, readonly AttemptTarget['kind'][]>> = {
  primary_recommended: ['required_assessment'],
  primary_topic_focus: ['required_assessment'], // FOC-03
  retry: ['required_assessment', 'debt_item'], // REC-02, DEBT-03; F8: a retry of either
  debt_clearing: ['debt_item'], // DEBT-03, DEBT-06
  extension: [], // EXT-05: never substitutes for a primary
  baseline: [], // BASE-05
  post_log: [],
  manual_revision: [],
  gdl: [], // DEBT-09
};

export function createDebtState(): DebtState {
  return { items: [], locked: false, lastClosedOn: null, requiredResolvedOn: null };
}

function isAfter(a: LocalDate, b: LocalDate): boolean {
  return daysBetween(b, a) > 0;
}

function validateLuIds(ids: readonly string[], what: string): void {
  if (ids.length === 0) throw new InvalidInputError(`${what} needs at least one due LU`);
  if (new Set(ids).size !== ids.length) throw new InvalidInputError(`${what} lists an LU twice`);
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0) throw new InvalidInputError(`${what} has an invalid LU id`);
  }
}

/** Validates a debt state's consistency (DOMAIN_MODEL RevisionDebt invariants). */
export function validateDebtState(state: DebtState, params: ParameterSet): void {
  let previous: LocalDate | null = null;
  for (const item of state.items) {
    assertLocalDate(item.requiredOn, 'requiredOn');
    validateLuIds(item.dueLuIds, `Debt item ${item.requiredOn}`);
    if (previous !== null && !isAfter(item.requiredOn, previous)) {
      throw new InvalidInputError('Debt items must be distinct days, oldest first');
    }
    if (state.lastClosedOn === null || isAfter(item.requiredOn, state.lastClosedOn)) {
      throw new InvalidInputError('A debt item exists only for a closed day (DEBT-01)');
    }
    previous = item.requiredOn;
  }
  if (state.lastClosedOn !== null) assertLocalDate(state.lastClosedOn, 'lastClosedOn');
  if (state.requiredResolvedOn !== null) {
    assertLocalDate(state.requiredResolvedOn, 'requiredResolvedOn');
    if (state.lastClosedOn !== null && !isAfter(state.requiredResolvedOn, state.lastClosedOn)) {
      throw new InvalidInputError('requiredResolvedOn must be an open (unclosed) day');
    }
  }
  // The lock engages only at count ≥ threshold, and the only decrease (a cleared item) also releases it.
  if (state.locked && state.items.length < params.debt.lockThreshold) {
    throw new InvalidInputError(`A locked state has ≥ ${params.debt.lockThreshold} outstanding items (DEBT-04)`);
  }
}

/**
 * The day's required assessment (DEBT-01): the active Exam Prep LUs due or overdue on `on`
 * (next due ≤ on), or null when there are none. GDL LUs never count (DEBT-09); exited and inactive LUs
 * have no due date. A newly logged LU is due on its Day 1 (D-02 invariant 1), so it is included from
 * then; Day-0 learning alone does not make the Day-0 primary required and creates no debt (CAD-03; audit Q-33).
 *
 * Evaluate it on the schedules as they stood at the **start** of the day, before that day's evidence:
 * the day's reviews move the due dates of the LUs they assess, but the day was still a day on which
 * assessment was due. The same value is passed to closeDebtDay for that day.
 */
export function requiredAssessmentFor(
  lus: readonly { readonly luId: string; readonly domain: 'exam_prep' | 'gdl'; readonly schedule: RevisionSchedule }[],
  on: LocalDate,
): RequiredAssessment | null {
  assertLocalDate(on, 'on');
  const dueLuIds = lus
    .filter((lu) => lu.domain === 'exam_prep' && lu.schedule.status === 'active' && lu.schedule.nextDueOn !== null && daysBetween(lu.schedule.nextDueOn, on) >= 0)
    .map((lu) => lu.luId);
  if (new Set(lus.map((lu) => lu.luId)).size !== lus.length) throw new InvalidInputError('An LU is listed twice');
  return dueLuIds.length > 0 ? { dueLuIds } : null;
}

/**
 * Applies one finished attempt to the debt state (DEBT-03, DEBT-05, A-15).
 * A qualifying attempt of an unlock-capable kind resolves exactly the target it was issued for and,
 * when locked, releases the lock. Everything else changes nothing; its answered responses are still
 * evidence elsewhere (CMP-03, CMP-05, EXT-04).
 */
export function applyAttemptToDebt(state: DebtState, attempt: DebtAttempt, params: ParameterSet): DebtUpdate {
  validateDebtState(state, params);
  validateAttemptScore(attempt.score, params);
  assertLocalDate(attempt.on, 'on');
  if (state.lastClosedOn !== null && !isAfter(attempt.on, state.lastClosedOn)) {
    throw new InvalidInputError(`The attempt's day (${attempt.on}) is already closed (last closed ${state.lastClosedOn})`);
  }
  if (state.requiredResolvedOn !== null && state.requiredResolvedOn !== attempt.on) {
    throw new InvalidInputError(`Day ${state.requiredResolvedOn} must be closed before attempts on ${attempt.on}`);
  }
  const allowed = TARGETS_BY_KIND[attempt.kind];
  if (allowed === undefined) throw new InvalidInputError(`Unknown attempt kind "${String(attempt.kind)}"`);
  const target = attempt.issuedFor;
  if (target !== null) {
    if (!allowed.includes(target.kind)) {
      throw new InvalidInputError(`A ${attempt.kind} attempt cannot be issued for a ${target.kind} (DEBT-03, DEBT-05, EXT-05)`);
    }
    if (target.kind === 'debt_item') assertLocalDate(target.requiredOn, 'issuedFor.requiredOn');
  } else if (attempt.kind === 'debt_clearing') {
    throw new InvalidInputError('A debt-clearing quiz is issued for a specific debt item (DEBT-03, A-15)');
  }

  const none = (noEffect: DebtNoEffectCause): DebtUpdate => ({ state, noEffect, transitions: [], parameterSetVersion: params.version, engineVersion: ENGINE_VERSION });
  if (attempt.kind === 'gdl') return none('gdl');
  if (allowed.length === 0) return none('not_unlock_capable');
  if (!attempt.score.qualifying) return none('not_qualifying');
  if (target === null) return none('no_target');

  const transitions: DebtTransition[] = [];
  let next: DebtState;
  if (target.kind === 'required_assessment') {
    if (state.requiredResolvedOn === attempt.on) return none('already_resolved');
    // Today's required assessment: never becomes debt; the count is unchanged (DEBT-03, DEBT-05).
    next = { ...state, requiredResolvedOn: attempt.on };
    transitions.push({ kind: 'required_assessment_resolved', on: attempt.on });
  } else {
    const index = state.items.findIndex((item) => item.requiredOn === target.requiredOn);
    if (index < 0) return none('target_not_outstanding');
    next = { ...state, items: state.items.filter((_, i) => i !== index) };
    transitions.push({ kind: 'debt_item_cleared', requiredOn: target.requiredOn });
  }
  if (state.locked) {
    next = { ...next, locked: false }; // one resolving qualifying attempt unlocks, even if count ≥ 3 (C-10)
    transitions.push({ kind: 'lock_released' });
  }
  return { state: next, noEffect: null, transitions, parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
}

/**
 * Closes a local day (domain event DayClosed). If the day had a required assessment that no qualifying
 * attempt resolved, it becomes a debt item (DEBT-01); if that increment makes the count ≥ the threshold,
 * the lock engages, or re-engages (DEBT-04, C-10). Days close in order, one at a time, so none is skipped.
 */
export function closeDebtDay(state: DebtState, on: LocalDate, required: RequiredAssessment | null, params: ParameterSet): DebtUpdate {
  validateDebtState(state, params);
  assertLocalDate(on, 'on');
  if (state.lastClosedOn !== null && on !== addDays(state.lastClosedOn, 1)) {
    throw new InvalidInputError(`Days close one at a time: expected ${addDays(state.lastClosedOn, 1)}, got ${on}`);
  }
  if (state.requiredResolvedOn !== null && state.requiredResolvedOn !== on) {
    throw new InvalidInputError(`An attempt resolved the required assessment of ${state.requiredResolvedOn}, not ${on}`);
  }
  if (required === null && state.requiredResolvedOn === on) {
    throw new InvalidInputError(`An attempt resolved a required assessment on ${on}, but none was required`);
  }
  if (required !== null) validateLuIds(required.dueLuIds, 'A required assessment');

  const closed: DebtState = { ...state, lastClosedOn: on, requiredResolvedOn: null };
  if (required === null || state.requiredResolvedOn === on) {
    return { state: closed, noEffect: null, transitions: [], parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
  }
  const items = [...state.items, { requiredOn: on, dueLuIds: [...required.dueLuIds] }];
  const transitions: DebtTransition[] = [{ kind: 'debt_item_created', requiredOn: on }];
  let locked = state.locked;
  if (items.length >= params.debt.lockThreshold && !locked) {
    locked = true;
    transitions.push({ kind: 'lock_engaged' });
  }
  return { state: { ...closed, items, locked }, noEffect: null, transitions, parameterSetVersion: params.version, engineVersion: ENGINE_VERSION };
}

/** LOG-05, DEBT-08: the lock blocks only new Exam Prep logging; GDL logging is always available. */
export function canLogLearning(state: DebtState, domain: 'exam_prep' | 'gdl', params: ParameterSet): boolean {
  validateDebtState(state, params);
  return domain === 'gdl' || !state.locked;
}
