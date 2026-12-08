/**
 * Journey engine: the application-side sequencing of @mars/core calls over an in-memory journey state.
 * It holds no rules of its own: every score, date, state and threshold comes from the core. The live
 * request path and the replay verifier both run these functions, so replay checks the same code path.
 *
 * - Day ledger (DEBT-01, Q-33, D-09 §3.3): close every earlier day in order, then open today once.
 * - Logging (D-25, LOG-04, Q-31): new LU → new cycle; active LU → C7 re-log; exited LU → recorded only.
 * - Submission (TECHNICAL_ARCHITECTURE §4.3, D-23 §2): score → evidence per LU → debt → readiness.
 */
import {
  addDays,
  applyAttemptToDebt,
  applyLuEvidence,
  applyRelearnToSchedule,
  closeDebtDay,
  computeReadinessSnapshot,
  createMasteryState,
  createRetentionState,
  createRevisionSchedule,
  daysBetween,
  ENGINE_VERSION,
  PARAMETER_SET_V2,
  parseLocalDate,
  requiredAssessmentFor,
  scoreAttempt,
  type AssessedResponse,
  type AttemptKind,
  type AttemptScore,
  type AttemptTarget,
  type DebtState,
  type DebtTransition,
  type DebtUpdate,
  type LocalDate,
  type LuState,
  type QuestionSource,
  type ReadinessSnapshot,
} from '@mars/core';
import type { Catalog } from './catalog.ts';

export const PARAMS = PARAMETER_SET_V2;

export interface LedgerDay {
  readonly required: readonly string[] | null;
  closed: boolean;
}

export interface JourneyState {
  readonly startedOn: LocalDate;
  readonly lus: Map<string, LuState>;
  debt: DebtState;
  readonly ledger: Map<LocalDate, LedgerDay>;
  /** Every answered response so far, in order (D-04 input). */
  readonly history: AssessedResponse[];
  /** Questions this student has answered at least once (A-13 first-time; D-26 unseen-first). */
  readonly answered: Set<string>;
  snapshot: ReadinessSnapshot | null;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function sortedLuIds(state: JourneyState): string[] {
  return [...state.lus.keys()].sort(byText);
}

export function requiredOn(state: JourneyState, day: LocalDate): readonly string[] | null {
  const lus = sortedLuIds(state).map((luId) => ({ luId, domain: 'exam_prep' as const, schedule: state.lus.get(luId)!.schedule }));
  return requiredAssessmentFor(lus, day)?.dueLuIds ?? null;
}

export interface DayChanges {
  readonly opened: { readonly day: LocalDate; readonly required: readonly string[] | null }[];
  readonly closed: LocalDate[];
  readonly transitions: DebtTransition[];
}

/** Closes every earlier unclosed day in order and opens `today` (each day is opened exactly once). */
export function catchUp(state: JourneyState, today: LocalDate): DayChanges {
  const changes: DayChanges = { opened: [], closed: [], transitions: [] };
  const open = (day: LocalDate): LedgerDay => {
    let entry = state.ledger.get(day);
    if (entry === undefined) {
      // Nothing happened on a day without a ledger row, so the current state is its start-of-day state.
      entry = { required: requiredOn(state, day), closed: false };
      state.ledger.set(day, entry);
      changes.opened.push({ day, required: entry.required });
    }
    return entry;
  };
  let day = state.debt.lastClosedOn === null ? state.startedOn : addDays(state.debt.lastClosedOn, 1);
  if (daysBetween(day, today) < 0 && state.debt.lastClosedOn !== null) {
    throw new Error(`Local date ${today} is before an already closed day; dates never move backwards (D-27 §2)`);
  }
  while (daysBetween(day, today) > 0) {
    const entry = open(day);
    const update = closeDebtDay(state.debt, day, entry.required === null ? null : { dueLuIds: entry.required }, PARAMS);
    state.debt = update.state;
    entry.closed = true;
    changes.closed.push(day);
    changes.transitions.push(...update.transitions);
    day = addDays(day, 1);
  }
  open(today);
  return changes;
}

export type LogOutcome = 'cycle_started' | 'relearn_logged' | 'recorded_only_exited';

/** A structured learning session (D-25). Returns the outcome per LU, in the given order. */
export function applyLog(state: JourneyState, luIds: readonly string[], today: LocalDate): { luId: string; outcome: LogOutcome }[] {
  return luIds.map((luId) => {
    const existing = state.lus.get(luId);
    if (existing === undefined) {
      state.lus.set(luId, {
        retention: createRetentionState(today, PARAMS),
        mastery: createMasteryState(),
        schedule: createRevisionSchedule(today, PARAMS).schedule,
      });
      return { luId, outcome: 'cycle_started' };
    }
    if (existing.schedule.status === 'active') {
      state.lus.set(luId, { ...existing, schedule: applyRelearnToSchedule(existing.schedule, today, PARAMS).schedule });
      return { luId, outcome: 'relearn_logged' };
    }
    if (existing.schedule.status === 'exited') return { luId, outcome: 'recorded_only_exited' }; // EXIT-02, Q-31
    throw new Error(`LU ${luId} is inactive; inactive-LU handling is deferred (D-07)`);
  });
}

export type QuizKindName = 'primary' | 'debt_clearing';

export function attemptKindOf(kind: QuizKindName): AttemptKind {
  return kind === 'primary' ? 'primary_recommended' : 'debt_clearing';
}

/** One presented question and the student's answer, with the question metadata used (stored with the response). */
export interface PresentedResponse {
  readonly questionId: string;
  readonly answered: boolean;
  readonly correct: boolean;
  readonly pointsEarned: number;
  readonly pointsPossible: number;
  readonly level: 1 | 2 | 3 | 4;
  readonly source: QuestionSource;
  readonly examEquivalent: boolean;
  readonly difficulty: number | null;
  readonly luIds: readonly string[];
  readonly topicIds: readonly string[];
}

export interface UnitChange {
  readonly luId: string;
  readonly before: LuState;
  readonly after: LuState;
  readonly exited: boolean;
  readonly changed: boolean;
  readonly reasons: readonly string[];
}

export interface SubmissionOutcome {
  readonly score: AttemptScore;
  readonly firstTime: readonly boolean[];
  readonly units: readonly UnitChange[];
  readonly debt: DebtUpdate;
  readonly snapshot: ReadinessSnapshot | null;
}

export interface SubmissionInput {
  readonly kind: QuizKindName;
  readonly plannedOn: LocalDate;
  /** The quiz's target exactly as stored (`quiz.issued_for`); validated by `validTarget`, never trusted. */
  readonly issuedFor: unknown;
  readonly today: LocalDate;
  readonly examAttemptOn: LocalDate | null;
  readonly responses: readonly PresentedResponse[];
}

/**
 * The stored target if it is one this quiz kind can be issued for (A-15, D-26 §2), otherwise null. A missing or
 * malformed target resolves nothing and is never replaced by another one (Q-34).
 */
export function validTarget(kind: QuizKindName, stored: unknown): AttemptTarget | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const target = stored as { readonly kind?: unknown; readonly requiredOn?: unknown };
  if (kind === 'primary') return target.kind === 'required_assessment' ? { kind: 'required_assessment' } : null;
  if (target.kind !== 'debt_item' || typeof target.requiredOn !== 'string') return null;
  try {
    return { kind: 'debt_item', requiredOn: parseLocalDate(target.requiredOn) };
  } catch {
    return null;
  }
}

/** A submitted quiz, processed in the specified order. Mutates `state`; the caller persists the result. */
export function applySubmission(state: JourneyState, catalog: Catalog, input: SubmissionInput): SubmissionOutcome {
  // A-13: first-time is decided before this attempt adds its own answers.
  const firstTime = input.responses.map((r) => r.answered && !state.answered.has(r.questionId));

  // CMP-01…05: over every presented question; unanswered questions earn nothing and produce no evidence.
  const score = scoreAttempt(
    {
      status: 'submitted',
      questions: input.responses.map((r) => ({ questionId: r.questionId, pointsPossible: r.pointsPossible, answer: r.answered ? { pointsEarned: r.pointsEarned } : null })),
    },
    PARAMS,
  );

  // D-23 §2 per LU: D-01 → D-03 → D-02, exit on the same event. Only LUs the student has a cycle for.
  const kind = attemptKindOf(input.kind);
  const answered = input.responses.map((r, i) => ({ r, firstTime: firstTime[i] === true })).filter((x) => x.r.answered);
  const touched = [...new Set(answered.flatMap((x) => x.r.luIds))].filter((luId) => state.lus.has(luId)).sort(byText);
  const units: UnitChange[] = touched.map((luId) => {
    const before = state.lus.get(luId)!;
    const result = applyLuEvidence(
      {
        state: before,
        attemptKind: kind,
        responses: answered
          .filter((x) => x.r.luIds.includes(luId))
          .map((x) => ({
            correct: x.r.correct,
            difficulty: x.r.difficulty,
            mappedLuCount: x.r.luIds.length,
            level: x.r.level,
            source: x.r.source,
            examEquivalent: x.r.examEquivalent,
            firstTime: x.firstTime,
          })),
        assessedOn: input.today,
        confidence: null,
        examAttemptOn: input.examAttemptOn,
      },
      PARAMS,
    );
    state.lus.set(luId, result.state);
    const reasons = [...result.retention.reasons, ...result.mastery.reasons, ...(result.schedule?.reasons ?? [])].map((r) => r.code);
    return { luId, before, after: result.state, exited: result.exited, changed: result.retention.outcome === 'applied' || result.mastery.outcome === 'applied', reasons };
  });

  // DEBT-03/05, A-15: the quiz resolves only the target it was issued for (D-27 §2, as amended for M0).
  // - A required assessment belongs to the day the quiz was built. Once that day has closed it cannot be resolved,
  //   so a late primary quiz is evidence only.
  // - A debt item stays a valid target while it is outstanding, whatever day the quiz is submitted. If it is no
  //   longer outstanding the core changes nothing (`target_not_outstanding`) and never infers another item.
  // - A missing or malformed stored target is no target (Q-34). The core rejects a debt-clearing attempt without
  //   one (A-15), and with no target there is nothing it could clear or unlock, so the debt state is left exactly
  //   as it is, reported as the core reports a targetless attempt: `not_qualifying`, else `no_target`.
  const late = input.plannedOn !== input.today;
  const target = validTarget(input.kind, input.issuedFor);
  const issuedFor = late && target?.kind === 'required_assessment' ? null : target;
  const debt: DebtUpdate =
    kind === 'debt_clearing' && issuedFor === null
      ? { state: state.debt, noEffect: score.qualifying ? 'no_target' : 'not_qualifying', transitions: [], parameterSetVersion: PARAMS.version, engineVersion: ENGINE_VERSION }
      : applyAttemptToDebt(state.debt, { kind, on: input.today, issuedFor, score }, PARAMS);
  state.debt = debt.state;

  // RDY-06: displayed readiness changes only with new assessment evidence, and only for the chapters it touches.
  for (const x of answered) {
    state.history.push({
      topicIds: x.r.topicIds,
      correct: x.r.correct,
      level: x.r.level,
      source: x.r.source,
      examEquivalent: x.r.examEquivalent,
      firstTime: x.firstTime,
      baseline: false,
    });
    state.answered.add(x.r.questionId);
  }
  let snapshot: ReadinessSnapshot | null = null;
  if (answered.length > 0) {
    snapshot = computeReadinessSnapshot(
      {
        importance: catalog.importance,
        bank: catalog.bank,
        lus: sortedLuIds(state).map((id) => {
          const s = state.lus.get(id)!;
          return { id, topicIds: catalog.units.get(id)?.topicIds ?? [], retention: s.retention, mastery: s.mastery, highestAvailableLevel: catalog.highestLevelByUnit.get(id) ?? 0 };
        }),
        responses: state.history,
        trigger: {
          kind: 'assessment',
          answeredTopicIds: [...new Set(answered.flatMap((x) => x.r.topicIds))].sort(byText),
          changedLuIds: units.filter((u) => u.changed).map((u) => u.luId),
        },
        previous: state.snapshot,
      },
      PARAMS,
    );
    state.snapshot = snapshot;
  }

  return { score, firstTime, units, debt, snapshot };
}
