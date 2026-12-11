/**
 * Interim deterministic quiz selection, policy `qs-2` (D-26; `qs-2` adds the Q-50 question cap). Pure: the same inputs always give the same quiz.
 */
import type { LocalDate } from '@mars/core';
import type { CatalogQuestion } from './catalog.ts';

export const SELECTION_VERSION = 'qs-2';
/** TIME-01 target; never above MAX_PRIMARY_DURATION_MIN = 20 (TIME-02). */
export const QUIZ_BUDGET_SECONDS = 15 * 60;
/** Q-50: at most this many questions per quiz; selection stops at whichever limit (this or the budget) is reached first. */
export const MAX_QUIZ_QUESTIONS = 16;

export interface EligibleUnit {
  readonly luId: string;
  readonly nextDueOn: LocalDate | null;
  readonly masteryLevel: number;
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

export function selectQuestions(
  units: readonly EligibleUnit[],
  questionsByUnit: ReadonlyMap<string, readonly CatalogQuestion[]>,
  answered: ReadonlySet<string>,
  budgetSeconds: number = QUIZ_BUDGET_SECONDS,
  maxQuestions: number = MAX_QUIZ_QUESTIONS,
): { readonly questions: SelectedQuestion[]; readonly estimatedSeconds: number } {
  // Step 1: most overdue first, then LU id.
  const ordered = [...units].sort((a, b) => byText(a.nextDueOn ?? '9999-12-31', b.nextDueOn ?? '9999-12-31') || byText(a.luId, b.luId));
  const queues = ordered.map((u) => {
    const targetLevel = Math.min(u.masteryLevel + 1, 4);
    return { unit: u, targetLevel, queue: rankCandidates(questionsByUnit.get(u.luId) ?? [], targetLevel, answered), done: false };
  });
  const chosen = new Set<string>();
  const selected: SelectedQuestion[] = [];
  let seconds = 0;
  // Step 3: rounds; each LU offers its next question; a question that does not fit ends that LU's turn.
  // Q-50: stop as soon as the quiz holds maxQuestions. The round order is kept, so every LU's first question comes
  // before any LU's second.
  for (let added = true; added && selected.length < maxQuestions; ) {
    added = false;
    for (const entry of queues) {
      if (selected.length >= maxQuestions) break;
      if (entry.done) continue;
      let next = entry.queue.shift();
      while (next !== undefined && chosen.has(next.id)) next = entry.queue.shift(); // a shared question counts once
      if (next === undefined || seconds + next.durationSeconds > budgetSeconds) {
        entry.done = true;
        continue;
      }
      chosen.add(next.id);
      seconds += next.durationSeconds;
      selected.push({ questionId: next.id, luId: entry.unit.luId, dueOn: entry.unit.nextDueOn, targetLevel: entry.targetLevel });
      added = true;
    }
  }
  return { questions: selected, estimatedSeconds: seconds };
}
