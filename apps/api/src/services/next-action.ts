/**
 * The dashboard's next recommended action (DASH-01 item 1, DESIGN_PRINCIPLES §1). Pure: it states the journey's
 * situation honestly (DESIGN §4, §5) and decides nothing about debt itself, which the core owns (DEBT-01…05).
 * Messages never contain a date: the web renders `nextReviewOn` itself.
 */
import type { NextAction } from '@mars/contracts';
import { addDays, daysBetween, type LocalDate } from '@mars/core';

export interface NextActionInput {
  /** Today's required assessment (DEBT-01): none due, open, or resolved by a qualifying primary quiz. */
  readonly requiredToday: 'none' | 'open' | 'resolved';
  /** Whether a primary quiz built today has been submitted (D-26 §2). */
  readonly primarySubmitted: boolean;
  readonly debtOutstanding: number;
  readonly locked: boolean;
  readonly hasUnits: boolean;
  /** The next review date (reviewOutlook), or null. */
  readonly nextReviewOn: LocalDate | null;
  /** Active units still due after today's review was resolved: carried forward to tomorrow (Q-51, DEBT-02). */
  readonly carriedForward: number;
  /** DEBT_LOCK_THRESHOLD (DEBT-04), from the parameter set. */
  readonly lockThreshold: number;
}

/**
 * The first review date strictly after today, or null. Units due today or overdue that did not fit in today's quiz
 * are carried forward (DEBT-02, SCH-03) and are never shown as a "next review" of today or an earlier date.
 */
export function firstReviewAfter(dueDates: readonly LocalDate[], today: LocalDate): LocalDate | null {
  let first: LocalDate | null = null;
  for (const date of dueDates) {
    if (daysBetween(today, date) > 0 && (first === null || daysBetween(date, first) > 0)) first = date;
  }
  return first;
}

/**
 * Q-51: once today's required review is resolved, an active unit still due or overdue was carried forward. It makes
 * tomorrow's required review (DEBT-01) and is first in line then, so the next review is tomorrow. With nothing
 * carried, the next review is the first due date strictly after today, as before. Counted from stored state only.
 */
export function reviewOutlook(
  dueDates: readonly LocalDate[],
  today: LocalDate,
  requiredResolved: boolean,
): { readonly nextReviewOn: LocalDate | null; readonly carriedForward: number } {
  const carriedForward = requiredResolved ? dueDates.filter((date) => daysBetween(date, today) >= 0).length : 0;
  return { carriedForward, nextReviewOn: carriedForward > 0 ? addDays(today, 1) : firstReviewAfter(dueDates, today) };
}

const quizzes = (n: number): string => `${n} backlog ${n === 1 ? 'quiz is' : 'quizzes are'}`;

export function deriveNextAction(input: NextActionInput): NextAction {
  const { requiredToday, primarySubmitted, debtOutstanding, locked, hasUnits, nextReviewOn, carriedForward, lockThreshold } = input;
  // Open and submitted means today's primary quiz scored below 35%: no retry is offered (D-27 §2), and the required
  // assessment becomes a debt item when the day closes (DEBT-01). The dashboard must not call that "up to date".
  const notCleared = requiredToday === 'open' && primarySubmitted;

  if (requiredToday === 'open' && !primarySubmitted) {
    // TODO(D-26 §3 step 5, QS-04): this says "ready" even when no quiz can be built (no_questions / nothing_eligible); unreachable with the current content.
    return { kind: 'take_primary_quiz', message: locked ? "Take today's quiz. A qualifying score (35%) also unlocks logging." : "Today's review quiz is ready." };
  }

  if (debtOutstanding > 0) {
    if (locked) {
      // DEBT-04/05: the lock is framed as protecting progress, with one way out (DESIGN §5).
      const today = notCleared ? " Today's review isn't cleared yet, so it joins them at midnight." : '';
      return {
        kind: 'clear_debt',
        message: `New learning logs are paused: ${debtOutstanding} quizzes are waiting.${today} Clear one to keep logging. This protects what you've already learned.`,
      };
    }
    if (notCleared) {
      // DEBT-04: today's review becomes a debt item at midnight, and that increment engages the lock when the count
      // reaches the threshold. State the rule, never a prediction: the student may still clear quizzes today. Clearing
      // one avoids the lock only when the count would otherwise land exactly on the threshold.
      const rule = debtOutstanding + 1 >= lockThreshold ? ` At midnight, if ${lockThreshold} or more quizzes are waiting, new learning logs pause.` : '';
      const remedy = debtOutstanding + 1 === lockThreshold ? ' Clearing one today keeps you below that.' : '';
      const pause = rule + remedy;
      return {
        kind: 'clear_debt',
        message: `Today's review isn't cleared yet, so it joins your backlog at midnight.${pause} ${quizzes(debtOutstanding)} waiting. Clear one to move toward zero.`,
      };
    }
    return { kind: 'clear_debt', message: `${quizzes(debtOutstanding)} waiting. Clear one to move toward zero.` };
  }

  if (notCleared) {
    return {
      kind: 'required_not_cleared',
      message: "Today's review isn't cleared yet. Your answers still count as evidence. It joins your backlog at midnight, and one qualifying quiz (35%) clears it.",
    };
  }

  if (!hasUnits) return { kind: 'log_learning', message: 'Log what you learned today. Your first review is the next day.' };
  if (requiredToday === 'resolved' && carriedForward > 0) {
    // Q-51: never "up to date" while carried units wait for tomorrow.
    const waiting = carriedForward === 1 ? "1 topic didn't fit and is" : `${carriedForward} topics didn't fit and are`;
    return { kind: 'log_learning', message: `Today's review is done. ${waiting} first in line tomorrow.` };
  }
  return { kind: 'log_learning', message: nextReviewOn === null ? "You're up to date." : "You're up to date until your next review." };
}
