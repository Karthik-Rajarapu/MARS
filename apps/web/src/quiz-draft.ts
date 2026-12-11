/**
 * P1-4: in-progress quiz answers survive a reload or an expired sign-in. They are kept in localStorage, keyed by
 * student and quiz, until the submission succeeds. The server still scores the answers (D-27 §2): the draft only
 * holds the student's selections.
 */
import type { Api } from './api.ts';
import type { KeyValueStore } from './session.ts';

export type Answers = Record<string, number>;

interface DraftQuiz {
  readonly quizId: string;
  readonly questions: readonly { readonly questionId: string; readonly options: readonly unknown[] }[];
}

export function draftKey(userId: string, quizId: string): string {
  return `mars.quizDraft.${userId}.${quizId}`;
}

/** Saved answers for this student's quiz, keeping only those that still fit its questions and options. */
export function loadDraft(store: KeyValueStore, userId: string, quiz: DraftQuiz): Answers {
  let raw: string | null;
  try {
    raw = store.getItem(draftKey(userId, quiz.quizId));
  } catch {
    return {};
  }
  if (raw === null) return {};
  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof saved !== 'object' || saved === null) return {};
  const answers: Answers = {};
  for (const q of quiz.questions) {
    const option = (saved as Record<string, unknown>)[q.questionId];
    if (typeof option === 'number' && Number.isInteger(option) && option >= 0 && option < q.options.length) answers[q.questionId] = option;
  }
  return answers;
}

export function saveDraft(store: KeyValueStore, userId: string, quizId: string, answers: Answers): void {
  try {
    store.setItem(draftKey(userId, quizId), JSON.stringify(answers));
  } catch {
    // Storage full or unavailable: the answers stay on the page, as before.
  }
}

export function clearDraft(store: KeyValueStore, userId: string, quizId: string): void {
  try {
    store.removeItem(draftKey(userId, quizId));
  } catch {
    // Nothing to clear.
  }
}

/** Submits the answers; the draft is cleared only after the server accepts them, so a failure keeps it. */
export async function submitQuiz(api: Api, store: KeyValueStore, userId: string, quiz: DraftQuiz, answers: Answers): Promise<void> {
  await api.post(`/journey/quizzes/${quiz.quizId}/submission`, {
    answers: quiz.questions.map((q) => ({ questionId: q.questionId, selectedOption: answers[q.questionId] ?? null })),
  });
  clearDraft(store, userId, quiz.quizId);
}
