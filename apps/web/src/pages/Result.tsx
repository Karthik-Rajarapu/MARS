import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { QuizResult, QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { masteryName, percent, shortDate } from '../format.ts';

/** POST-01 (first-release subset): score and status, what was retained, retention and mastery, readiness, next reviews. */
export function ResultPage() {
  const { api } = useAuth();
  const { quizId = '' } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState<QuizResult | null>(null);
  const [quiz, setQuiz] = useState<QuizView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.get<QuizResult>(`/journey/quizzes/${quizId}/result`), api.get<QuizView>(`/journey/quizzes/${quizId}`)])
      .then(([r, q]) => {
        setResult(r);
        setQuiz(q);
      })
      .catch((e: Error) => setError(e.message));
  }, [api, quizId]);

  if (result === null || quiz === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const retained = result.units.filter((u) => (u.retentionAfter ?? 0) >= 0.5);

  return (
    <>
      <section className="card primary">
        <p className="big">{percent(result.score)}</p>
        {result.qualifying ? (
          <p className="ok">
            Completed. {result.cleared === 'required_assessment' ? "Today's review is done." : result.cleared === 'debt_item' ? 'One backlog quiz cleared.' : ''}
            {result.lockReleased ? ' Learning logs are unlocked.' : ''}
          </p>
        ) : (
          <p className="warn">Not cleared yet. Your answers still count as evidence of what you know.</p>
        )}
        <p className="muted">35% marks a quiz as completed; it is not a mastery score.</p>
        {result.debtOutstanding > 0 && (
          <p>
            {result.debtOutstanding} backlog {result.debtOutstanding === 1 ? 'quiz' : 'quizzes'} left{result.locked ? '; logging stays paused until a qualifying quiz' : ''}.
          </p>
        )}
        <button onClick={() => navigate('/')}>Back to dashboard</button>
      </section>

      <section className="card">
        <h2>Retention and mastery</h2>
        {retained.length > 0 && <p>You retained: {retained.map((u) => u.title).join(', ')}.</p>}
        <table>
          <thead>
            <tr>
              <th>Learning unit</th>
              <th>Retention</th>
              <th>Mastery</th>
              <th>Next review</th>
            </tr>
          </thead>
          <tbody>
            {result.units.map((u) => (
              <tr key={u.learningUnitId}>
                <td>{u.title}</td>
                <td>
                  {u.retentionBefore === null ? '' : `${percent(u.retentionBefore)} → `}
                  {percent(u.retentionAfter)}
                </td>
                <td>{u.masteryAfter === u.masteryBefore ? masteryName(u.masteryAfter) : `${masteryName(u.masteryBefore)} → ${masteryName(u.masteryAfter)}`}</td>
                <td>{u.exited ? 'Retention locked in' : shortDate(u.nextDueOn)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {result.readiness !== null && (
        <section className="card">
          <h2>Exam readiness</h2>
          <p>
            Overall readiness is now <strong>{percent(result.readiness.overall)}</strong>, updated from this quiz's evidence for the chapters it covered.
          </p>
        </section>
      )}

      <section className="card">
        <h2>Answers</h2>
        <ol>
          {quiz.questions.map((q) => {
            const r = result.questions.find((x) => x.questionId === q.questionId);
            return (
              <li key={q.questionId}>
                <p>{q.stem}</p>
                <p className={r?.correct ? 'correct' : 'incorrect'}>
                  {!r?.answered ? 'Not answered. ' : r.correct ? 'Correct. ' : 'Incorrect. '}
                  Answer: {q.options[r?.correctOption ?? 0]}
                </p>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
