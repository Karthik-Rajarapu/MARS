import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { minutes } from '../format.ts';

/** Answers stay in the browser until submission (D-27 §2); the server scores them. */
export function QuizPage() {
  const { api } = useAuth();
  const { quizId = '' } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState<QuizView | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get<QuizView>(`/journey/quizzes/${quizId}`)
      .then((q) => (q.submitted ? navigate(`/result/${quizId}`, { replace: true }) : setQuiz(q)))
      .catch((e: Error) => setError(e.message));
  }, [api, quizId, navigate]);

  const submit = async () => {
    if (quiz === null) return;
    const unanswered = quiz.questions.filter((q) => answers[q.questionId] === undefined).length;
    if (unanswered > 0 && !window.confirm(`${unanswered} question(s) are unanswered and will score 0. Submit anyway?`)) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/journey/quizzes/${quiz.quizId}/submission`, {
        answers: quiz.questions.map((q) => ({ questionId: q.questionId, selectedOption: answers[q.questionId] ?? null })),
      });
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
              <input type="radio" name={q.questionId} checked={answers[q.questionId] === index} onChange={() => setAnswers({ ...answers, [q.questionId]: index })} />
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
