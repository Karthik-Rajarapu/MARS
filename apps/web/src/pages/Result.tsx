import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { sectionHref } from '../home-sections.ts';
import type { Dashboard, QuizResult, QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { masteryName, percent, shortDate } from '../format.ts';
import {
  answeredCorrectlyLine,
  backlogLine,
  correctLine,
  exitedLines,
  nextReviewOn,
  pointsLine,
  QUALIFYING_NOTE,
  quizLabel,
  readinessTile,
  resultHeadline,
  scoreHint,
  statusCopy,
  unitCountCell,
} from '../result.ts';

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
  const readiness = readinessTile(result);
  const nextReview = nextReviewOn(result.units);
  const correctCount = result.questions.filter((q) => q.correct).length;

  return (
    <div className="result">
      {/* Q-55: one faint ember pill behind the page. */}
      <div className="page-pill" aria-hidden="true" />
      <section className="card result-hero">
        <p className="sec-tag">
          <span aria-hidden="true">01 · </span>
          {quizLabel(result)}
        </p>
        <h1 className="result-headline">{resultHeadline(result)}</h1>
        <p className="result-score-line">
          {correctLine(result)} · <span className="result-score">Score {percent(result.score)}</span>
        </p>
        {points !== null && <p className="result-points">{points}</p>}
        <p className="result-status">{status.text}</p>
        {exits.length > 0 && (
          // EXIT-02, F11: the only celebratory element, shown only when a unit exited on this quiz.
          <div className="result-celebration">
            <svg className="result-planet" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
              <circle cx="28" cy="28" r="27.5" />
              <circle cx="28" cy="28" r="20" />
              <circle className="result-planet-body" cx="28" cy="28" r="11" />
            </svg>
            <div>
              {exits.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="card result-stats" aria-label="Quiz summary">
        <div className="result-stat-row">
          <div className="result-stat">
            <StatIcon kind="correct" />
            <p className="label">Correct</p>
            <p className="result-stat-value">
              {correctCount} / {result.questions.length}
            </p>
          </div>
          <div className="result-stat">
            <StatIcon kind="score" />
            <p className="label">Score</p>
            <p className="result-stat-value">{percent(result.score)}</p>
            <p className="result-stat-hint">{scoreHint(result)}</p>
          </div>
          <div className="result-stat">
            <StatIcon kind="readiness" />
            <p className="label">Readiness</p>
            <p className={readiness.assessed ? 'result-stat-value' : 'result-stat-value result-stat-none'}>{readiness.value}</p>
            <p className="result-stat-hint">{readiness.hint}</p>
          </div>
          <div className="result-stat">
            <StatIcon kind="calendar" />
            <p className="label">Next review</p>
            <p className="result-stat-value">{nextReview === null ? '—' : shortDate(nextReview)}</p>
          </div>
        </div>
        <p className="result-note">{QUALIFYING_NOTE}</p>
      </section>

      <section className="result-next">
        <StatIcon kind="calendar" />
        <div className="result-next-text">
          {dashboard !== null && (
            <>
              <p className="label">Next</p>
              <p className="result-next-message">{dashboard.nextAction.message}</p>
            </>
          )}
          {backlog !== null && <p className="result-next-backlog">{backlog}</p>}
        </div>
        {/* Q-56: back to the dashboard section of the one-page home. */}
        <button type="button" className="result-pill" onClick={() => navigate(sectionHref('dashboard'))}>
          Back to dashboard
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </section>

      <section className="card" aria-labelledby="result-units-title">
        <p className="sec-tag" aria-hidden="true">
          02 · RETENTION
        </p>
        <h2 id="result-units-title" className="sec-title">
          Retention and mastery
        </h2>
        <p>{answeredCorrectlyLine(result.units)}</p>
        <ul className="result-units">
          {result.units.map((u) => (
            <li key={u.learningUnitId}>
              <div className="result-unit-head">
                <span className="result-unit-title">{u.title}</span>
                {u.exited ? (
                  <span className="result-locked">
                    <LockIcon />
                    Retention locked in
                  </span>
                ) : (
                  <span className="result-unit-next">Next review {shortDate(u.nextDueOn)}</span>
                )}
              </div>
              <div className="unit-tags">
                <span className="tag">{unitCountCell(u)} correct</span>
                <span className="tag">
                  Retention {u.retentionBefore === null ? '' : `${percent(u.retentionBefore)} → `}
                  {percent(u.retentionAfter)}
                </span>
                <span className="tag">{u.masteryAfter === u.masteryBefore ? masteryName(u.masteryAfter) : `L${u.masteryBefore} → L${u.masteryAfter}`}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <p className="sec-tag" aria-hidden="true">
          03 · ANSWERS
        </p>
        <details className="result-answers">
          <summary>Review answers ({quiz.questions.length})</summary>
          <ol>
            {quiz.questions.map((q, i) => {
              const r = result.questions.find((x) => x.questionId === q.questionId);
              const state = !r?.answered ? 'unanswered' : r.correct ? 'correct' : 'incorrect';
              return (
                <li key={q.questionId}>
                  <p className="label">Q{i + 1}</p>
                  <p className="stem">{q.stem}</p>
                  {/* §5: an incorrect answer is shown in ink, never red. */}
                  <p className={`result-answer ${state}`}>
                    {state === 'correct' && <MarkIcon kind="check" />}
                    {state === 'incorrect' && <MarkIcon kind="cross" />}
                    <span className="result-answer-state">{state === 'correct' ? 'Correct' : state === 'incorrect' ? 'Incorrect' : 'Not answered'}</span>
                    <span className="result-answer-key">Answer: {q.options[r?.correctOption ?? 0]}</span>
                  </p>
                </li>
              );
            })}
          </ol>
        </details>
      </section>
    </div>
  );
}

const svgProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const;

function StatIcon({ kind }: { kind: 'correct' | 'score' | 'readiness' | 'calendar' }) {
  return (
    <svg className="result-icon" width="22" height="22" viewBox="0 0 24 24" {...svgProps}>
      {kind === 'correct' && (
        <>
          <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
          <path d="M8 12.5l2.75 2.75L16 9.5" />
        </>
      )}
      {kind === 'score' && (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="0.75" />
        </>
      )}
      {kind === 'readiness' && <path d="M5 20V14M12 20V9M19 20V4" />}
      {kind === 'calendar' && (
        <>
          <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </>
      )}
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" {...svgProps} strokeWidth={2}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function MarkIcon({ kind }: { kind: 'check' | 'cross' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...svgProps} strokeWidth={2.5}>
      {kind === 'check' ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M6 6l12 12M18 6L6 18" />}
    </svg>
  );
}
