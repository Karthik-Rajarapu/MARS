import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { JourneyProgress } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { attemptText, overallText, startedText, subjectSummary, unitStatusLabel } from '../progress.ts';

/** RDY-03, DASH-01: where the student stands on the whole exam. Read-only; wording comes from progress.ts. */
export function ProgressPage() {
  const { api } = useAuth();
  const [data, setData] = useState<JourneyProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<JourneyProgress>('/journey/progress').then(setData).catch((e: Error) => setError(e.message));
  }, [api]);

  if (data === null) return error !== null ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;

  return (
    <>
      <section className="card primary">
        <p className="muted">{data.examName}</p>
        <h1>{attemptText(data.daysUntilAttempt)}</h1>
        <p className="big">{overallText(data.readiness)}</p>
        <p>{startedText(data.chapters)}</p>
        <Link to="/">Back to today</Link>
      </section>

      <section className="card">
        <h2>Subjects</h2>
        {data.chapters.map((chapter) => {
          const s = subjectSummary(chapter);
          return (
            <details key={chapter.chapterId} className="subject">
              <summary>
                <span className="subject-title">{s.title}</span>
                <span className="subject-stats">
                  <span>{s.readiness}</span>
                  <span className="muted">Coverage {s.coverage}</span>
                  <span className="muted">Main weakness: {s.mainWeakness}</span>
                </span>
              </summary>
              {s.components.length > 0 && <p className="muted">{s.components.join(' · ')}</p>}
              {chapter.topics.map((topic) => (
                <div key={topic.topicId} className="topic">
                  <h3>{topic.title}</h3>
                  <ul>
                    {topic.units.map((u) => (
                      <li key={u.learningUnitId}>
                        <span>{u.title}</span>
                        <span className="muted">{unitStatusLabel(u, data.today)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          );
        })}
      </section>
    </>
  );
}
