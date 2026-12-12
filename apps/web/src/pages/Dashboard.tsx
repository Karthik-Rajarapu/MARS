import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Dashboard, JourneyProgress, QuizView } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { examDate, percent, shortDate } from '../format.ts';
import { chapterDisplay } from '../readiness.ts';
import { nextReviewPoint, retentionSegmentOf, retentionSegments, unitsEmptyText, unitsInReview, type RetentionSegment } from '../units.ts';
import { useHeroNav } from '../hero-nav.tsx';
import { DemoClockButton } from './DemoClockButton.tsx';
import { ForgettingCurveGraphic } from './ForgettingCurveGraphic.tsx';
import { Hero } from './Hero.tsx';
import { ReadinessSection } from './ReadinessSection.tsx';
import { RingGauge } from './RingGauge.tsx';
import { SegmentedRing } from './SegmentedRing.tsx';
import { StatCards } from './StatCards.tsx';

const SEGMENT_NAMES: Record<RetentionSegment, string> = { retained: 'Retained', due: 'Due for review', notQuizzed: 'Not yet quizzed' };
const SEGMENT_CLASSES: Record<RetentionSegment, string> = { retained: 'seg-retained', due: 'seg-due', notQuizzed: 'seg-not-quizzed' };
const SEGMENT_ORDER: readonly RetentionSegment[] = ['retained', 'due', 'notQuizzed'];
const topics = (n: number) => `${n} ${n === 1 ? 'topic' : 'topics'}`;
/** The emphasis rule is unchanged: the button for the next action is primary, the others secondary. */
const heroButton = (primary: boolean) => (primary ? 'hero-btn hero-btn-primary' : 'hero-btn hero-btn-secondary');

/** DASH-01: the next action first, then readiness, then retention and mastery, then revision state. */
export function DashboardPage() {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Q-54: the subjects for the readiness section, from the existing GET /journey/progress. Asked after the dashboard
  // request, which opens and closes local days (withJourney), so progress reads the same caught-up stored state.
  const [progress, setProgress] = useState<JourneyProgress | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api
      .get<Dashboard>('/journey/dashboard')
      .then((dashboard) => {
        setData(dashboard);
        return api.get<JourneyProgress>('/journey/progress').then(
          (p) => {
            setProgress(p);
            setProgressError(null);
          },
          (e: Error) => setProgressError(e.message),
        );
      })
      .catch((e: Error) => setError(e.message));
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

  // Q-54: the top bar repeats the hero's quiz button, on / only and only when a primary quiz is the next action.
  const { setCta } = useHeroNav();
  const onHome = useLocation().pathname === '/';
  const quizAvailable = data?.nextAction.kind === 'take_primary_quiz';
  const startQuizRef = useRef(startQuiz);
  useEffect(() => {
    startQuizRef.current = startQuiz;
  });
  useEffect(() => {
    if (!onHome || !quizAvailable) return;
    setCta({ label: "Start today's quiz", disabled: busy, onClick: () => void startQuizRef.current('primary') });
    return () => setCta(null);
  }, [onHome, quizAvailable, busy, setCta]);

  if (data === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const { nextAction, debt, readiness } = data;
  const next = nextReviewPoint(data.units, data.today, data.nextReviewOn);
  const segments = retentionSegments(data.units, data.today);
  const inReview = unitsInReview(data.units);
  // Up to three topics for the chips: due ones first (they need attention), then the server's order.
  const chips = [...inReview.filter((u) => retentionSegmentOf(u, data.today) === 'due'), ...inReview.filter((u) => retentionSegmentOf(u, data.today) !== 'due')].slice(0, 3);

  return (
    <>
      {/* Q-54: dark hero with the next action and its buttons, decided exactly as before (DASH-01). */}
      <Hero
        message={nextAction.message}
        // DASH-01 items 2–3: readiness by subject, right under the next action. Progress cannot yet open a chosen
        // subject, so a card opens the Progress page.
        after={<ReadinessSection progress={progress} error={progressError} onOpen={() => navigate('/progress')} />}
      >
        <div className="hero-dark-actions">
          {nextAction.kind === 'take_primary_quiz' && (
            <button className="hero-btn hero-btn-primary" disabled={busy} onClick={() => void startQuiz('primary')}>
              Start today's quiz <span aria-hidden="true">→</span>
            </button>
          )}
          {debt.outstanding > 0 && (
            <button className={heroButton(nextAction.kind === 'clear_debt')} disabled={busy} onClick={() => void startQuiz('debt_clearing')}>
              Clear a backlog quiz
            </button>
          )}
          {debt.locked ? (
            // DEBT-04/05: logging is paused at the lock, so the log button gives way to the notice.
            <span className="notice hero-notice">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <rect x="4" y="3" width="2.5" height="10" rx="1" fill="currentColor" />
                <rect x="9.5" y="3" width="2.5" height="10" rx="1" fill="currentColor" />
              </svg>
              New learning logs are paused until a qualifying quiz.
            </span>
          ) : (
            // required_not_cleared: no retry is offered today (D-27 §2), so logging stays the primary action.
            <Link to="/log" className={heroButton(nextAction.kind === 'log_learning' || nextAction.kind === 'required_not_cleared')}>
              Log what you learned
            </Link>
          )}
        </div>
        {error !== null && <p className="error hero-error">{error}</p>}
      </Hero>

      {/* Q-55: three real values, under readiness by subject. */}
      <StatCards readiness={readiness} progress={progress} />

      <section className="card today-card" aria-labelledby="dash-schedule-title">
        <div className="today-visual">
          <ForgettingCurveGraphic {...(next === null ? {} : { highlightDay: next.day, highlightLabel: next.label })} />
        </div>
        <p className="sec-tag" aria-hidden="true">
          04 · REVISION SCHEDULE
        </p>
        <h2 id="dash-schedule-title" className="sec-title">
          Revision schedule
        </h2>
        {/* The contracts carry only the full exam name, so there is no short-name tag. */}
        <p className="today-meta sec-sub">
          {data.journey.examName} · Exam on {examDate(data.journey.attemptOn, data.today)} · Today is {shortDate(data.today)}
        </p>
        {data.nextReviewOn !== null && <p className="today-review">Next review: {shortDate(data.nextReviewOn)}</p>}
        <div className="today-demo">
          <DemoClockButton onAdvanced={reload} />
        </div>
      </section>

      <div className="dash-grid">
        <section className="card dash-readiness" aria-labelledby="dash-chapters-title">
          <p className="sec-tag" aria-hidden="true">
            05 · READINESS BY CHAPTER
          </p>
          <h2 id="dash-chapters-title" className="sec-title">
            Readiness by chapter
          </h2>
          <div className="ring-row">
            <RingGauge
              value={readiness.status === 'assessed' ? readiness.overall : null}
              label="readiness"
              ariaLabel={readiness.status === 'assessed' ? `Exam readiness ${Math.round(readiness.overall * 100)} percent` : 'Exam readiness not yet assessed'}
            />
            <p className="ring-row-text muted">
              {readiness.status === 'not_yet_assessed' ? 'Not yet assessed. ' : ''}Readiness grows only from quiz evidence, never from logging alone.
            </p>
          </div>
          {readiness.status === 'assessed' && (
            <>
              <table className="data-table">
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
                        <tr className="components-row">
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
          <p className="card-footer">
            <Link to="/progress">See progress across the whole syllabus</Link>
          </p>
        </section>

        <div className="dash-side">
          <section className="card" aria-labelledby="dash-retention-title">
            <p className="sec-tag" aria-hidden="true">
              06 · RETENTION
            </p>
            <h2 id="dash-retention-title" className="sec-title">
              What you are retaining
            </h2>
            {/* Segments come from server facts only (units.ts retentionSegments); exited units stay out (EXIT-02). */}
            <div className="ring-row">
              <SegmentedRing
                centreLabel="topics"
                ariaLabel={`What you are retaining: ${topics(segments.total)} in review, ${segments.retained} retained, ${segments.due} due for review, ${segments.notQuizzed} not yet quizzed`}
                segments={SEGMENT_ORDER.map((key) => ({
                  key,
                  count: segments[key],
                  className: SEGMENT_CLASSES[key],
                  title: `${SEGMENT_NAMES[key]}: ${topics(segments[key])}`,
                }))}
              />
              {segments.total === 0 ? (
                <div>
                  <p className="ring-row-text muted">{unitsEmptyText(data.units)}</p>
                  {segments.mastered > 0 && <p className="ring-mastered">{topics(segments.mastered)} mastered</p>}
                </div>
              ) : (
                <div>
                  <ul className="ring-legend">
                    {SEGMENT_ORDER.map((key) => (
                      <li key={key}>
                        <span className={`ring-legend-swatch ${SEGMENT_CLASSES[key]}`} aria-hidden="true" />
                        {SEGMENT_NAMES[key]}
                        <span className="ring-legend-count">{segments[key]}</span>
                      </li>
                    ))}
                  </ul>
                  {segments.mastered > 0 && <p className="ring-mastered">{topics(segments.mastered)} mastered</p>}
                </div>
              )}
            </div>
            {chips.length > 0 && (
              <ul className="topic-chips">
                {chips.map((u) => {
                  const retention = u.demonstratedRetention === null ? 'not yet assessed' : percent(u.demonstratedRetention);
                  const segment = SEGMENT_NAMES[retentionSegmentOf(u, data.today)];
                  return (
                    <li key={u.learningUnitId} className="topic-chip" title={`${u.title}: retention ${retention} · ${segment} · next review ${shortDate(u.nextDueOn)}`}>
                      <div className="topic-chip-head">
                        <span className="topic-chip-title">{u.title}</span>
                        <span className="topic-chip-value">{u.demonstratedRetention === null ? 'Not yet assessed' : retention}</span>
                      </div>
                      {u.demonstratedRetention === null ? (
                        <div className="topic-chip-bar empty" aria-hidden="true" />
                      ) : (
                        <div className="topic-chip-bar" aria-hidden="true">
                          <span style={{ width: `${Math.min(100, Math.max(0, u.demonstratedRetention * 100))}%` }} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {debt.outstanding > 0 && (
            <section className="card" aria-labelledby="dash-backlog-title">
              <p className="sec-tag" aria-hidden="true">
                07 · BACKLOG
              </p>
              <h2 id="dash-backlog-title" className="sec-title">
                Revision backlog
              </h2>
              <p>
                {debt.outstanding} unfinished required {debt.outstanding === 1 ? 'quiz' : 'quizzes'} (from {debt.items.map((i) => shortDate(i.requiredOn)).join(', ')}).
                {debt.locked ? ' Logging new Exam Prep learning is paused; quizzes and your dashboard stay available.' : ' Three unfinished quizzes pause new learning logs.'}
              </p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
