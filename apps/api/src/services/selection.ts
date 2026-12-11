/**
 * Interim deterministic quiz selection, policy `qs-3` (D-26; `qs-2` added the Q-50 question cap, `qs-3` is Q-51
 * "enough to advance, or carry forward"). Pure: the same inputs always give the same quiz.
 */
import { addDays, daysBetween, type LocalDate } from '@mars/core';
import type { CatalogQuestion } from './catalog.ts';
import { PARAMS } from './engine.ts';

export const SELECTION_VERSION = 'qs-3';
/** TIME-01 target; never above MAX_PRIMARY_DURATION_MIN = 20 (TIME-02). */
export const QUIZ_BUDGET_SECONDS = 15 * 60;
/** Q-50: at most this many questions per quiz; selection stops at whichever limit (this or the budget) is reached first. */
export const MAX_QUIZ_QUESTIONS = 16;
/** D-03 A1 N_MIN for L1..L4, from the parameter set: the block a unit needs at its target level to advance (Q-51). */
const N_MIN = PARAMS.mastery.minWeightedEvidence;
/** EXIT-01 E2: the Day-21 minimum, from the parameter set (D-03 §13 reuses interval.minCycleDays). */
const EXIT_MIN_DAY = PARAMS.interval.minCycleDays;

export interface EligibleUnit {
  readonly luId: string;
  readonly nextDueOn: LocalDate | null;
  readonly masteryLevel: number;
  /** Cycle anchor (Day 0), for the exit-eligible priority (Q-51, E2). */
  readonly anchorOn: LocalDate;
}

export interface SelectedQuestion {
  readonly questionId: string;
  readonly luId: string;
  readonly dueOn: LocalDate | null;
  readonly targetLevel: number;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** D-26 §3 step 2: candidates at or below the target level, closest to it first, unseen first, then by id. */
export function rankCandidates(questions: readonly CatalogQuestion[], targetLevel: number, answered: ReadonlySet<string>): CatalogQuestion[] {
  return questions
    .filter((q) => q.level <= targetLevel)
    .sort((a, b) => b.level - a.level || Number(answered.has(a.id)) - Number(answered.has(b.id)) || byText(a.id, b.id));
}

/** Q-51: an exit-eligible review targets L4 on or after Day 21 of the unit's cycle (EXIT-01 E2). */
function exitEligible(u: EligibleUnit, today: LocalDate): boolean {
  return u.masteryLevel >= 3 && daysBetween(addDays(u.anchorOn, EXIT_MIN_DAY), today) >= 0;
}

export function selectQuestions(
  units: readonly EligibleUnit[],
  questionsByUnit: ReadonlyMap<string, readonly CatalogQuestion[]>,
  answered: ReadonlySet<string>,
  today: LocalDate,
  budgetSeconds: number = QUIZ_BUDGET_SECONDS,
  maxQuestions: number = MAX_QUIZ_QUESTIONS,
): { readonly questions: SelectedQuestion[]; readonly estimatedSeconds: number } {
  // Step 1 (Q-51): units that can advance today (at least N_MIN unseen target-level questions) before units that cannot;
  // within each group, exit-eligible reviews first, then most overdue, then LU id.
  const targetOf = (u: EligibleUnit): number => Math.min(u.masteryLevel + 1, 4);
  const canAdvance = new Map(
    units.map((u) => {
      const t = targetOf(u);
      const unseen = (questionsByUnit.get(u.luId) ?? []).filter((q) => q.level === t && !answered.has(q.id)).length;
      return [u.luId, unseen >= N_MIN[t - 1]!];
    }),
  );
  const ordered = [...units].sort(
    (a, b) =>
      Number(canAdvance.get(b.luId)) - Number(canAdvance.get(a.luId)) ||
      Number(exitEligible(b, today)) - Number(exitEligible(a, today)) ||
      byText(a.nextDueOn ?? '9999-12-31', b.nextDueOn ?? '9999-12-31') ||
      byText(a.luId, b.luId),
  );
  const chosen = new Set<string>();
  const selected: SelectedQuestion[] = [];
  let seconds = 0;
  const pick = (entry: { unit: EligibleUnit; targetLevel: number }, q: CatalogQuestion): void => {
    chosen.add(q.id);
    seconds += q.durationSeconds;
    selected.push({ questionId: q.id, luId: entry.unit.luId, dueOn: entry.unit.nextDueOn, targetLevel: entry.targetLevel });
  };

  // Step 3, blocks (Q-51): each unit gets a whole block (one that lets an all-correct review advance it, or one question
  // when it cannot advance today), or nothing today (it stays
  // due, DEBT-02). A block that does not fit the budget or the cap (Q-50) is skipped; a later, smaller one may fit.
  const included: { unit: EligibleUnit; targetLevel: number; queue: CatalogQuestion[]; done: boolean }[] = [];
  for (const unit of ordered) {
    const targetLevel = targetOf(unit);
    const queue = rankCandidates(questionsByUnit.get(unit.luId) ?? [], targetLevel, answered).filter((q) => !chosen.has(q.id)); // a shared question counts once
    if (queue.length === 0) continue; // QS-04: nothing to ask
    const unseenAtTarget = queue.filter((q) => q.level === targetLevel && !answered.has(q.id)).length;
    // N_MIN[t] when that many unseen target-level questions remain. Fewer cannot advance the unit today (D-03 A1; repeats
    // do not count, A-13), so it gets one question (Q-51): it is reviewed without taking time from units that can advance.
    const nMin = N_MIN[targetLevel - 1]!;
    const size = unseenAtTarget >= nMin ? nMin : 1;
    const block = queue.slice(0, size);
    const blockSeconds = block.reduce((sum, q) => sum + q.durationSeconds, 0);
    if (selected.length + block.length > maxQuestions || seconds + blockSeconds > budgetSeconds) continue; // carried forward
    const entry = { unit, targetLevel, queue: queue.slice(size), done: false };
    for (const q of block) pick(entry, q);
    included.push(entry);
  }

  // Step 3, fill: remaining time and slots go round-robin to the units already included; a question that does not fit ends
  // that unit's turn.
  for (let added = true; added && selected.length < maxQuestions; ) {
    added = false;
    for (const entry of included) {
      if (selected.length >= maxQuestions) break;
      if (entry.done) continue;
      let next = entry.queue.shift();
      while (next !== undefined && chosen.has(next.id)) next = entry.queue.shift();
      if (next === undefined || seconds + next.durationSeconds > budgetSeconds) {
        entry.done = true;
        continue;
      }
      pick(entry, next);
      added = true;
    }
  }
  return { questions: selected, estimatedSeconds: seconds };
}
