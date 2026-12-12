import type { JourneyProgress, ProgressChapter, ProgressUnit } from '@mars/contracts';
import { SectionLink } from '../section-nav.tsx';
import { attemptText, componentBars, isDueNow, NOT_STARTED, overallText, splitByStarted, subjectSummary, topicCountText, unitStatusLabel } from '../progress.ts';
import { NOT_YET_ASSESSED } from '../readiness.ts';

/**
 * RDY-03, DASH-01a: where the student stands on the whole exam. Read-only; wording comes from progress.ts. A section of
 * the one-page home (Q-56): it shows the GET /journey/progress the home page already loaded, so it is not fetched twice.
 */
export function ProgressSection({
  number,
  progress: data,
  error,
}: {
  number: string;
  progress: JourneyProgress | null;
  error: string | null;
}) {
  const header = (
    <header className="prog-header">
      <p className="sec-tag" aria-hidden="true">
        {number} · PROGRESS
      </p>
      <h2 id="progress-title" className="sec-title">
        Progress
      </h2>
      <p className="prog-intro sec-sub">Where you stand across the syllabus. Readiness moves only with quiz evidence, never with time or logging alone.</p>
      {data !== null && <p className="label prog-exam">{data.examName}</p>}
    </header>
  );

  if (data === null)
    return (
      <>
        {header}
        {error !== null ? <p className="error prog-status">{error}</p> : <p className="muted prog-status">Loading…</p>}
      </>
    );

  const { started, notStarted } = splitByStarted(data.chapters);
  const days = data.daysUntilAttempt;
  const overall = data.readiness.status === 'assessed' ? data.readiness.overall : null;

  return (
    <>
      {header}

      <div className="prog-tiles">
        <section className="prog-tile prog-tile-dark">
          <p className="label">Time left</p>
          {days >= 2 ? (
            <p className="prog-tile-main">
              <span className="prog-big">{days}</span> days to your exam
            </p>
          ) : (
            // D-11: today, tomorrow and a passed date use the existing wording, not a countdown.
            <p className="prog-tile-text">{attemptText(days)}</p>
          )}
        </section>

        <section className="prog-tile">
          <p className="label">Overall readiness</p>
          {overall !== null ? (
            <>
              <p className="prog-tile-main">
                <span className="prog-big">{overallText(data.readiness)}</span>
              </p>
              <div className="prog-bar prog-bar-mars" aria-hidden="true">
                <span style={{ width: `${Math.min(1, Math.max(0, overall)) * 100}%` }} />
              </div>
            </>
          ) : (
            // DESIGN §4: not yet assessed is never 0%.
            <p className="prog-tile-text prog-none">{NOT_YET_ASSESSED}</p>
          )}
        </section>

        <section className="prog-tile">
          <p className="label">Subjects started</p>
          <p className="prog-tile-main">
            <span className="prog-big">{started.length}</span> of {data.chapters.length}
          </p>
          <div className="prog-segments" aria-hidden="true">
            {data.chapters.map((c) => (
              <span key={c.chapterId} className={c.started ? 'on' : undefined} />
            ))}
          </div>
          {started.length > 0 && <p className="prog-tile-note">{started.map((c) => c.title).join(', ')}</p>}
        </section>
      </div>

      {started.length > 0 && (
        <section className="prog-section">
          <h3 className="prog-subtitle">Subjects</h3>
          {started.map((chapter, i) => (
            <ChapterCard key={chapter.chapterId} chapter={chapter} today={data.today} open={i === 0} />
          ))}
        </section>
      )}

      {notStarted.length > 0 && (
        <section className="prog-section">
          <h3 className="label prog-label-heading">
            {NOT_YET_ASSESSED} · {notStarted.length} {notStarted.length === 1 ? 'subject' : 'subjects'}
          </h3>
          <ul className="prog-grid">
            {notStarted.map((c) => (
              <li key={c.chapterId} className="prog-mini">
                <span className="prog-mini-title">{c.title}</span>
                <span className="prog-mini-status">{NOT_STARTED}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="prog-back">
        <SectionLink section="dashboard">Back to today</SectionLink>
      </p>
    </>
  );
}

/** One started chapter (RDY-03): readiness, coverage, main weakness and components, then its topics and units. */
function ChapterCard({ chapter, today, open }: { chapter: ProgressChapter; today: string; open: boolean }) {
  const s = subjectSummary(chapter);
  const bars = componentBars(chapter);
  const assessed = s.readiness !== NOT_YET_ASSESSED;
  return (
    <details className="card prog-chapter" open={open}>
      <summary>
        <span className="prog-summary">
          <span className="prog-col">
            <span className="prog-chapter-title">{s.title}</span>
            <span className="prog-sub">Coverage {s.coverage}</span>
          </span>
          <span className="prog-col">
            <span className="label">Main weakness</span>
            <span className="prog-weakness">{s.mainWeakness}</span>
          </span>
          <span className="prog-col prog-col-end">
            {assessed ? (
              <>
                <span className="prog-readiness">{s.readiness}</span>
                <span className="label">Readiness</span>
              </>
            ) : (
              <span className="prog-none">{NOT_YET_ASSESSED}</span>
            )}
          </span>
          <Chevron />
        </span>
        {bars.length > 0 && (
          <span className="prog-components">
            {bars.map((b) => (
              <span className="prog-component" key={b.label}>
                <span className="prog-component-head">
                  <span className="prog-component-label">{b.label}</span>
                  <span className={b.fraction === null ? 'prog-component-text' : 'prog-component-value'}>{b.value}</span>
                </span>
                {b.fraction !== null && (
                  <span className="prog-bar" aria-hidden="true">
                    <span style={{ width: `${Math.min(1, Math.max(0, b.fraction)) * 100}%` }} />
                  </span>
                )}
              </span>
            ))}
          </span>
        )}
      </summary>

      <div className="prog-topics">
        {chapter.topics.map((topic) => (
          <details key={topic.topicId} className="prog-topic">
            <summary>
              <Chevron />
              <span className="prog-topic-title">{topic.title}</span>
              <span className="prog-topic-count">{topicCountText(topic)}</span>
            </summary>
            <table className="data-table prog-table">
              <thead>
                <tr>
                  <th>Unit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {topic.units.map((u) => (
                  <tr key={u.learningUnitId}>
                    <td>{u.title}</td>
                    <td>
                      <StatusBadge unit={u} today={today} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
      </div>
    </details>
  );
}

function StatusBadge({ unit, today }: { unit: ProgressUnit; today: string }) {
  const text = unitStatusLabel(unit, today);
  if (unit.status === 'locked_in')
    return (
      <span className="prog-badge prog-badge-locked">
        <LockIcon />
        {text}
      </span>
    );
  if (unit.status === 'in_review')
    return (
      <span className={isDueNow(unit, today) ? 'prog-badge prog-badge-review prog-badge-due' : 'prog-badge prog-badge-review'}>
        <CalendarIcon />
        {text}
      </span>
    );
  if (unit.status === 'coming_soon') return <span className="prog-badge prog-badge-soon">{text}</span>;
  return <span className="prog-badge prog-badge-plain">{text}</span>;
}

const svg = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

function Chevron() {
  return (
    <svg className="prog-chevron" width="18" height="18" viewBox="0 0 24 24" {...svg}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" {...svg} strokeWidth={2.5}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" {...svg}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}
