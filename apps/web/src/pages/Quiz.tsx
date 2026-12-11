import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { minutes } from '../format.ts';
import { clearDraft, loadDraft, saveDraft, submitQuiz, type Answers } from '../quiz-draft.ts';

/**
 * Answers stay in the browser until submission (D-27 §2); the server scores them. P1-4: they are also kept in
 * localStorage per student and quiz, so a reload or an expired sign-in does not lose them.
 */
export function QuizPage({ userId }: { userId: string }) {
  const { api } = useAuth();
  const { quizId = '' } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizView | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  if (quiz === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  return (
    <>
      <section className="card">
        <h1>{quiz.kind === 'primary' ? "Today's review quiz" : 'Backlog quiz'}</h1>
        <p className="muted">
          {quiz.questions.length} questions · {minutes(quiz.estimatedSeconds)}
        </p>
      </section>
      {quiz.questions.map((q, i) => (
        <section className="card" key={q.questionId}>
          <p className="muted">
            Question {i + 1} · L{q.level} · {q.points} {q.points === 1 ? 'mark' : 'marks'} · <span className="tag">{q.sourceLabel}</span>
          </p>
          <p className="stem">{q.stem}</p>
          {q.options.map((option, index) => (
            <label className="option" key={index}>
              <input type="radio" name={q.questionId} checked={answers[q.questionId] === index} onChange={() => choose(q.questionId, index)} />
              {option}
            </label>
          ))}
          <p className="muted">Why this question: {q.reason}</p>
        </section>
      ))}
      <div className="row">
        <button disabled={busy} onClick={() => void submit()}>
          Submit answers
        </button>
        {error !== null && <span className="error">{error}</span>}
      </div>
    </>
  );
}
