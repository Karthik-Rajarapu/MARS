import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Dashboard, QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { masteryName, percent, shortDate } from '../format.ts';
import { chapterDisplay } from '../readiness.ts';
import { unitsEmptyText, unitsInReview } from '../units.ts';
import { DemoClockButton } from './DemoClockButton.tsx';

/** DASH-01: the next action first, then readiness, then retention and mastery, then revision state. */
export function DashboardPage() {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    api.get<Dashboard>('/journey/dashboard').then(setData).catch((e: Error) => setError(e.message));
  }, [api]);
  useEffect(reload, [reload]);

  const startQuiz = async (kind: 'primary' | 'debt_clearing') => {
    setBusy(true);
    setError(null);
    try {
      const quiz = await api.post<QuizView>('/journey/quizzes', { kind });
      navigate(`/quiz/${quiz.quizId}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (data === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const { nextAction, debt, readiness } = data;

  return (
    <>
      <section className="card primary">
        <p className="muted">
          {data.journey.examName} · exam on {shortDate(data.journey.attemptOn)} · today is {shortDate(data.today)}
        </p>
        <h1>{nextAction.message}</h1>
        {data.nextReviewOn !== null && <p>Next review: {shortDate(data.nextReviewOn)}</p>}
        <div className="row">
          {nextAction.kind === 'take_primary_quiz' && (
            <button disabled={busy} onClick={() => void startQuiz('primary')}>
              Start today's quiz
            </button>
          )}
          {debt.outstanding > 0 && (
            <button className={nextAction.kind === 'clear_debt' ? '' : 'secondary'} disabled={busy} onClick={() => void startQuiz('debt_clearing')}>
              Clear a backlog quiz
            </button>
          )}
          {debt.locked ? (
            <span className="warn">New learning logs are paused until a qualifying quiz.</span>
          ) : (
            <Link to="/log">
              {/* required_not_cleared: no retry is offered today (D-27 §2), so logging stays the primary action. */}
              <button className={nextAction.kind === 'log_learning' || nextAction.kind === 'required_not_cleared' ? '' : 'secondary'}>Log learning</button>
            </Link>
          )}
        </div>
        {error !== null && <p className="error">{error}</p>}
        <DemoClockButton onAdvanced={reload} />
      </section>

      <section className="card">
        <h2>Exam readiness</h2>
        <p>
          <Link to="/progress">See progress across the whole syllabus</Link>
        </p>
        {readiness.status === 'not_yet_assessed' ? (
          <p className="muted">Not yet assessed. Readiness grows only from quiz evidence, never from logging alone.</p>
        ) : (
          <>
            <p className="big">{percent(readiness.overall)}</p>
            <table>
              <thead>
                <tr>
                  <th>Chapter</th>
                  <th>Readiness</th>
                  <th>Coverage</th>
                  <th>Main weakness</th>
                </tr>
              </thead>
              <tbody>
                {readiness.chapters.map((c) => {
                  // RDY-03, DESIGN §2: the server says whether a chapter is assessed; its components show beneath it.
                  const view = chapterDisplay(c);
                  return view.assessed ? (
                    <Fragment key={c.chapterId}>
                      <tr>
                        <td>{c.title}</td>
                        <td>{view.readiness}</td>
                        <td>{view.coverage}</td>
                        <td>{c.mainWeakness ?? '—'}</td>
                      </tr>
                      <tr>
                        <td></td>
                        <td colSpan={3} className="muted">
                          {view.components.map((x) => `${x.label} ${x.value}`).join(' · ')}
                        </td>
                      </tr>
                    </Fragment>
                  ) : (
                    <tr key={c.chapterId}>
                      <td>{c.title}</td>
                      <td colSpan={2}>{view.text}</td>
                      <td>—</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="card">
        <h2>What you are retaining</h2>
        {unitsEmptyText(data.units) !== null ? (
          <p className="muted">{unitsEmptyText(data.units)}</p>
        ) : (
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
              {unitsInReview(data.units).map((u) => (
                <tr key={u.learningUnitId}>
                  <td>{u.title}</td>
                  <td>{u.demonstratedRetention === null ? 'Not yet assessed' : percent(u.demonstratedRetention)}</td>
                  <td>{masteryName(u.masteryLevel)}</td>
                  <td>{shortDate(u.nextDueOn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {debt.outstanding > 0 && (
        <section className="card">
          <h2>Revision backlog</h2>
          <p>
            {debt.outstanding} unfinished required {debt.outstanding === 1 ? 'quiz' : 'quizzes'} (from {debt.items.map((i) => shortDate(i.requiredOn)).join(', ')}).
            {debt.locked ? ' Logging new Exam Prep learning is paused; quizzes and your dashboard stay available.' : ' Three unfinished quizzes pause new learning logs.'}
          </p>
        </section>
      )}
    </>
  );
}
