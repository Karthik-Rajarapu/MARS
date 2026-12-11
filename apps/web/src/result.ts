/**
 * Post-quiz result wording (POST-01, POST-02, DASH-01). Pure, tested with node:test. It decides wording only: whether
 * a quiz qualified, what it cleared, why nothing was cleared, and what was answered correctly all come from the
 * server. No threshold is applied here.
 */
import type { QuizResult, QuizView } from '@mars/contracts';
import { percent, shortDate } from './format.ts';

export type Tone = 'ok' | 'warn' | 'info';

export interface StatusCopy {
  readonly tone: Tone;
  readonly text: string;
}

const EVIDENCE = 'Your answers still count as evidence of what you know.';

/** Why an attempt cleared nothing, in words (core DebtNoEffectCause). */
export const NO_EFFECT_COPY: Readonly<Record<string, StatusCopy>> = {
  not_qualifying: { tone: 'warn', text: `Not cleared yet: this score is below the qualifying score, so nothing was cleared. ${EVIDENCE}` },
  already_resolved: { tone: 'info', text: `Today's review was already cleared by an earlier quiz, so this quiz cleared nothing more. ${EVIDENCE}` },
  target_not_outstanding: { tone: 'info', text: `The backlog quiz this was built for was already cleared, so this quiz cleared nothing more. ${EVIDENCE}` },
  no_target: {
    tone: 'info',
    text: `This quiz was not for a review that was still open when you submitted it (for example, it was started before midnight and submitted after), so it cleared nothing. ${EVIDENCE}`,
  },
  not_unlock_capable: { tone: 'info', text: `This kind of quiz doesn't clear reviews or backlog. ${EVIDENCE}` },
  gdl: { tone: 'info', text: `This kind of quiz doesn't clear reviews or backlog. ${EVIDENCE}` },
};

/** Shown if the server reports nothing cleared without a known reason. */
export const NOTHING_CLEARED: StatusCopy = { tone: 'info', text: `Nothing was cleared by this quiz. ${EVIDENCE}` };

export const QUALIFYING_NOTE = 'A qualifying score marks a quiz as completed; it is not a mastery score.';

export function statusCopy(result: Pick<QuizResult, 'cleared' | 'debtNoEffect' | 'lockReleased'>): StatusCopy {
  const unlocked = result.lockReleased ? ' Learning logs are unlocked.' : '';
  if (result.cleared === 'required_assessment') return { tone: 'ok', text: `Completed. Today's review is done.${unlocked}` };
  if (result.cleared === 'debt_item') return { tone: 'ok', text: `Completed. One backlog quiz cleared.${unlocked}` };
  return (result.debtNoEffect === null ? undefined : NO_EFFECT_COPY[result.debtNoEffect]) ?? NOTHING_CLEARED;
}

/** "X of Y correct", from question counts. */
export function correctLine(result: Pick<QuizResult, 'questions'>): string {
  const correct = result.questions.filter((q) => q.correct).length;
  return `${correct} of ${result.questions.length} correct`;
}

const pointWord = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`;

/**
 * Weighted points, only when some question of the quiz is worth other than 1 point; then it says what the points mean,
 * from the quiz's own (level, points) pairs. Null when every question is worth 1 (the points equal the correct count).
 */
export function pointsLine(result: Pick<QuizResult, 'pointsEarned' | 'pointsPossible'>, quiz: Pick<QuizView, 'questions'>): string | null {
  if (quiz.questions.every((q) => q.points === 1)) return null;
  const pairs = [...new Map(quiz.questions.map((q) => [`${q.level}:${q.points}`, q])).values()].sort((a, b) => a.level - b.level || a.points - b.points);
  const weights = pairs.map((q) => `level ${q.level} = ${pointWord(q.points)}`).join(', ');
  return `${result.pointsEarned} of ${pointWord(result.pointsPossible)}. Points weight harder questions: ${weights}.`;
}

/** POST-01 "what was retained": "By unit: Hashing 2 of 2 correct, …", the units with at least one correct answer. */
export function answeredCorrectlyLine(units: QuizResult['units']): string {
  const answered = units.filter((u) => u.answeredCorrectly > 0);
  if (answered.length === 0) return 'No question in this quiz was answered correctly this time.';
  return `By unit: ${answered.map((u) => `${u.title} ${u.answeredCorrectly} of ${u.questionsAsked} correct`).join(', ')}.`;
}

/** The per-unit cell, "x of y". */
export function unitCountCell(unit: Pick<QuizResult['units'][number], 'answeredCorrectly' | 'questionsAsked'>): string {
  return `${unit.answeredCorrectly} of ${unit.questionsAsked}`;
}

export function backlogLine(result: Pick<QuizResult, 'debtOutstanding' | 'locked'>): string | null {
  if (result.debtOutstanding === 0) return null;
  const n = result.debtOutstanding;
  return `${n} backlog ${n === 1 ? 'quiz' : 'quizzes'} left${result.locked ? '; logging stays paused until a qualifying quiz' : ''}.`;
}

/**
 * EXIT-02, USER_FLOWS F11: the post-quiz celebration, one line per unit that exited on this quiz, in result order.
 * Whether a unit exited is the server's (`exited`); this only words it. Re-entry is out of scope (D-27 §3), so the line
 * does not offer revision.
 */
export function exitedLines(units: readonly Pick<QuizResult['units'][number], 'title' | 'exited'>[]): string[] {
  return units.filter((u) => u.exited).map((u) => `Retention locked in for ${u.title}: you've proven it at exam level. MARS won't quiz you on it again.`);
}

/** The small label over the result: which quiz it was and the local day it was submitted. */
export function quizLabel(result: Pick<QuizResult, 'kind' | 'submittedOn'>): string {
  return `${result.kind === 'primary' ? "Today's review quiz" : 'Backlog quiz'} · ${shortDate(result.submittedOn)}`;
}

/**
 * The result headline (POST-02: celebrate only what the server says happened). An exit (EXIT-02, F11) comes first,
 * then what the quiz cleared, then "Not cleared yet." for a non-qualifying score (§5, never "failed"), and otherwise a
 * neutral "Quiz submitted." for the other no-effect causes. It never celebrates more than that.
 */
export function resultHeadline(result: Pick<QuizResult, 'cleared' | 'debtNoEffect' | 'units'>): string {
  if (result.units.some((u) => u.exited)) return 'Retention locked in.';
  if (result.cleared === 'required_assessment') return "Today's review is done.";
  if (result.cleared === 'debt_item') return 'Backlog quiz cleared.';
  if (result.debtNoEffect === 'not_qualifying') return 'Not cleared yet.';
  return 'Quiz submitted.';
}

/**
 * The short hint under the score (POST-01 qualifying status). Whether the quiz qualified is the server's; no threshold is
 * named here, so the copy cannot drift from the parameter set. The full meaning is QUALIFYING_NOTE.
 */
export function scoreHint(result: Pick<QuizResult, 'qualifying'>): string {
  return `${result.qualifying ? 'Qualifying' : 'Not qualifying yet'} · not a mastery score`;
}

export interface ReadinessTile {
  readonly value: string;
  readonly assessed: boolean;
  readonly hint: string;
}

/**
 * The readiness tile (POST-01, DESIGN §4). The server sends no readiness when no question was answered (no evidence), so
 * readiness did not move: "Unchanged", never "Not yet assessed" or 0%. A null overall is "Not yet assessed", never 0%.
 */
export function readinessTile(result: Pick<QuizResult, 'readiness'>): ReadinessTile {
  if (result.readiness === null) return { value: 'Unchanged', assessed: false, hint: 'No answers to add as evidence' };
  if (result.readiness.overall === null) return { value: 'Not yet assessed', assessed: false, hint: "From this quiz's evidence" };
  return { value: percent(result.readiness.overall), assessed: true, hint: "From this quiz's evidence" };
}

/** POST-01 next revision date: the earliest next review among the quiz's units that did not exit (EXIT-02: an exited unit has none). */
export function nextReviewOn(units: readonly Pick<QuizResult['units'][number], 'nextDueOn' | 'exited'>[]): string | null {
  const dates = units.filter((u) => !u.exited && u.nextDueOn !== null).map((u) => u.nextDueOn as string);
  return dates.length === 0 ? null : dates.sort()[0]!;
}
