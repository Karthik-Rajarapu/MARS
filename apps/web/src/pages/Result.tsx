import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Dashboard, QuizResult, QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { masteryName, percent, shortDate } from '../format.ts';
import { answeredCorrectlyLine, backlogLine, correctLine, exitedLines, pointsLine, QUALIFYING_NOTE, statusCopy, unitCountCell } from '../result.ts';

/**
 * POST-01 (first-release subset): score and status, what was answered correctly, retention and mastery, readiness,
 * next reviews, and the next action in the dashboard's own words (DASH-01). Wording lives in ../result.ts.
 */
export function ResultPage() {
  const { api } = useAuth();
  const { quizId = '' } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState<QuizResult | null>(null);
  const [quiz, setQuiz] = useState<QuizView | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.get<QuizResult>(`/journey/quizzes/${quizId}/result`), api.get<QuizView>(`/journey/quizzes/${quizId}`)])
      .then(([r, q]) => {
        setResult(r);
        setQuiz(q);
      })
      .catch((e: Error) => setError(e.message));
    // The next action as of now, from the dashboard itself, so the copy is the dashboard's (DASH-01).
    api.get<Dashboard>('/journey/dashboard').then(setDashboard).catch(() => setDashboard(null));
  }, [api, quizId]);

  if (result === null || quiz === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const status = statusCopy(result);
  const points = pointsLine(result, quiz);
  const backlog = backlogLine(result);
  const exits = exitedLines(result.units);

  return (
    <>
      <section className="card primary">
        <p className="big">{correctLine(result)}</p>
        <p>
          Score {percent(result.score)}
          {points !== null && <span className="muted"> · {points}</span>}
        </p>
        <p className={status.tone === 'info' ? '' : status.tone}>{status.text}</p>
        {exits.map((line) => (
          <p className="ok" key={line}>
            {line}
          </p>
        ))}
        <p className="muted">{QUALIFYING_NOTE}</p>
        {backlog !== null && <p>{backlog}</p>}
        {dashboard !== null && (
          <p>
            <strong>Next:</strong> {dashboard.nextAction.message}
          </p>
        )}
        <button onClick={() => navigate('/')}>Back to dashboard</button>
      </section>

      <section className="card">
        <h2>Retention and mastery</h2>
        <p>{answeredCorrectlyLine(result.units)}</p>
        <table>
          <thead>
            <tr>
              <th>Learning unit</th>
              <th>Answered correctly</th>
              <th>Retention</th>
              <th>Mastery</th>
              <th>Next review</th>
            </tr>
          </thead>
          <tbody>
            {result.units.map((u) => (
              <tr key={u.learningUnitId}>
                <td>{u.title}</td>
                <td>{unitCountCell(u)}</td>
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
                <p className="stem">{q.stem}</p>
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
