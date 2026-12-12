import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { isOfficialPyqLabel, minutes } from '../format.ts';
import { clearDraft, loadDraft, saveDraft, submitQuiz, type Answers } from '../quiz-draft.ts';

/**
 * Answers stay in the browser until submission (D-27 §2); the server scores them. P1-4: they are also kept in
 * localStorage per student and quiz, so a reload or an expired sign-in does not lose them.
 * One question is shown at a time; answers are still submitted all at once at the end.
 */
export function QuizPage({ userId }: { userId: string }) {
  const { api } = useAuth();
  const { quizId = '' } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizView | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Display state only: which question is on screen. Never saved to the draft or submitted.
  const [index, setIndex] = useState(0);

  useEffect(() => {
    api
      .get<QuizView>(`/journey/quizzes/${quizId}`)
      .then((q) => {
        if (q.submitted) {
          clearDraft(localStorage, userId, q.quizId);
          navigate(`/result/${quizId}`, { replace: true });
          return;
        }
        setAnswers(loadDraft(localStorage, userId, q)); // P1-4: restore
        setQuiz(q);
      })
      .catch((e: Error) => setError(e.message));
  }, [api, quizId, navigate, userId]);

  const choose = (questionId: string, option: number) => {
    const next = { ...answers, [questionId]: option };
    setAnswers(next);
    if (quiz !== null) saveDraft(localStorage, userId, quiz.quizId, next); // P1-4: save
  };

  const submit = async () => {
    if (quiz === null) return;
    const unanswered = quiz.questions.filter((q) => answers[q.questionId] === undefined).length;
    if (unanswered > 0 && !window.confirm(`${unanswered} question(s) are unanswered and will score 0. Submit anyway?`)) return;
    setBusy(true);
    setError(null);
    try {
      await submitQuiz(api, localStorage, userId, quiz, answers); // clears the draft only on success
      navigate(`/result/${quiz.quizId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  // Keyboard: ←/→ move between questions, 1–4 choose an option on the current one. Ignored while typing in a text field.
  // On a focused radio, ←/→ would natively change the answer, so they are taken for navigation instead (↑/↓ still choose).
  useEffect(() => {
    if (quiz === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t instanceof HTMLElement) {
        if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
        if (t instanceof HTMLInputElement && t.type !== 'radio' && t.type !== 'checkbox') return;
      }
      const last = quiz.questions.length - 1;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setIndex((i) => (e.key === 'ArrowLeft' ? Math.max(0, i - 1) : Math.min(last, i + 1)));
        return;
      }
      const n = Number(e.key);
      const q = quiz.questions[index];
      if (q !== undefined && Number.isInteger(n) && n >= 1 && n <= 4 && n <= q.options.length) {
        e.preventDefault();
        choose(q.questionId, n - 1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (quiz === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const total = quiz.questions.length;
  const current = Math.min(index, total - 1);
  const q = quiz.questions[current];
  if (q === undefined) return <p className="muted">This quiz has no questions.</p>;
  const isLast = current === total - 1;
  const answeredCount = quiz.questions.filter((x) => answers[x.questionId] !== undefined).length;
  const estimate = minutes(quiz.estimatedSeconds); // DESIGN §6: an estimate shown up front, never a timer.
  const stemId = `stem-${q.questionId}`;

  return (
    <div className="quiz">
      <section className="card quiz-card">
        <header className="quiz-head">
          <span className="quiz-chip">{quiz.kind === 'primary' ? "Today's review quiz" : 'Backlog quiz'}</span>
          <span className="quiz-estimate">{estimate.charAt(0).toUpperCase() + estimate.slice(1)}</span>
        </header>

        <p className="quiz-meta">
          <span className="label">
            L{q.level} · {q.points} {q.points === 1 ? 'mark' : 'marks'}
          </span>
          {/* QS-02: official PYQs are always visibly distinguishable. */}
          <span className={isOfficialPyqLabel(q.sourceLabel) ? 'tag tag-pyq' : 'tag'}>{q.sourceLabel}</span>
        </p>

        <div className="quiz-question">
          <span className="quiz-number" aria-hidden="true">
            Q{current + 1}.
          </span>
          <p className="quiz-stem stem" id={stemId}>
            <span className="visually-hidden">Question {current + 1}: </span>
            {q.stem}
          </p>
        </div>

        <div className="quiz-options" role="radiogroup" aria-labelledby={stemId} key={q.questionId}>
          {q.options.map((option, i) => (
            <label className="quiz-option" key={i}>
              <input type="radio" name={q.questionId} checked={answers[q.questionId] === i} onChange={() => choose(q.questionId, i)} />
              {/* Selected is a filled circle with a check, not colour alone (Q-55). */}
              <span className="quiz-radio" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" focusable="false">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <span>{option}</span>
            </label>
          ))}
        </div>

        <p className="quiz-why">Why this question: {q.reason}</p>

        <div className="quiz-nav">
          <button type="button" className="secondary quiz-pill" disabled={current === 0} onClick={() => setIndex(current - 1)}>
            <ArrowIcon direction="left" />
            Previous
          </button>
          {isLast ? (
            <button type="button" className="quiz-pill" disabled={busy} onClick={() => void submit()}>
              Submit answers
            </button>
          ) : (
            <button type="button" className="quiz-pill" onClick={() => setIndex(current + 1)}>
              Next
              <ArrowIcon direction="right" />
            </button>
          )}
        </div>
        {error !== null && (
          <p className="error quiz-error" role="alert">
            {error}
          </p>
        )}

        <footer className="quiz-progress">
          <span className="quiz-count">
            {current + 1} / {total}
          </span>
          <div
            className="quiz-bar"
            role="progressbar"
            aria-label="Questions answered"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={answeredCount}
          >
            <span style={{ width: `${(answeredCount / total) * 100}%` }} />
          </div>
          <ol className="quiz-steps">
            {quiz.questions.map((x, i) => {
              const answered = answers[x.questionId] !== undefined;
              const state = i === current ? 'current' : answered ? 'answered' : 'unanswered';
              return (
                <li key={x.questionId}>
                  <button
                    type="button"
                    className={`quiz-dot ${state}`}
                    aria-label={`Question ${i + 1}, ${answered ? 'answered' : 'unanswered'}`}
                    aria-current={i === current ? 'step' : undefined}
                    onClick={() => setIndex(i)}
                  />
                </li>
              );
            })}
          </ol>
        </footer>
      </section>
    </div>
  );
}

function ArrowIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {direction === 'left' ? <path d="M19 12H5M11 6l-6 6 6 6" /> : <path d="M5 12h14M13 6l6 6-6 6" />}
    </svg>
  );
}
