import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LogLearningResponse, SyllabusView } from '@mars/contracts';
import { ApiError } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { shortDate } from '../format.ts';
import { pickerUnits, submittableUnitIds, toggleUnit } from '../log-picker.ts';

/** LOG-01: topics from the official syllabus, then a bounded choice of curated learning units (D-25). */
export function LogLearningPage() {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [syllabus, setSyllabus] = useState<SyllabusView | null>(null);
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [whatLearned, setWhatLearned] = useState('');
  const [source, setSource] = useState('');
  const [difficulty, setDifficulty] = useState('medium');
  const [depth, setDepth] = useState('working');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<LogLearningResponse | null>(null);
  // One key per form, reused on retries, so a double submit is recorded once (D-09 §3.4).
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);

  useEffect(() => {
    api.get<SyllabusView>('/journey/syllabus').then(setSyllabus).catch((e: Error) => setError(e.message));
  }, [api]);

  const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const uniqueUnits = pickerUnits(syllabus, topicIds);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const body = {
        topicIds,
        learningUnitIds: submittableUnitIds(unitIds, uniqueUnits),
        whatLearned,
        source,
        perceivedDifficulty: difficulty,
        depth,
        ...(notes.trim() === '' ? {} : { notes }),
      };
      setDone(await api.post<LogLearningResponse>('/journey/learning-sessions', body, { 'idempotency-key': idempotencyKey }));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 423 ? "You've got 3 quizzes waiting. Clear one to keep logging new learning. This protects what you've already learned." : (e as Error).message);
    }
  };

  if (done !== null) {
    return (
      <section className="card">
        <h1>Recorded</h1>
        <ul>
          {done.units.map((u) => (
            <li key={u.learningUnitId}>
              <strong>{u.title}</strong>:{' '}
              {u.outcome === 'cycle_started'
                ? `first review on ${shortDate(u.nextDueOn)}`
                : u.outcome === 'relearn_logged'
                  ? `next review on ${shortDate(u.nextDueOn)}`
                  : 'already locked in; this does not restart its reviews'}
            </li>
          ))}
        </ul>
        <p className="muted">Readiness will update after you prove it in a quiz. Nothing is required today because of this log.</p>
        <button onClick={() => navigate('/')}>Back to dashboard</button>
      </section>
    );
  }

  return (
    <section className="card">
      <h1>Log what you learned</h1>
      {syllabus !== null && <p className="muted">{syllabus.label}. {syllabus.sourceNote}</p>}
      <form onSubmit={(e) => void submit(e)}>
        <fieldset>
          <legend>Syllabus topics you studied</legend>
          {syllabus?.chapters.map((c) => (
            <div key={c.id}>
              <strong>{c.title}</strong>
              {c.topics.map((t) => (
                <label key={t.id}>
                  <input type="checkbox" checked={topicIds.includes(t.id)} onChange={() => setTopicIds(toggle(topicIds, t.id))} disabled={t.learningUnits.length === 0} />
                  {t.title}
                  {t.learningUnits.length === 0 && <span className="muted"> (not available yet)</span>}
                </label>
              ))}
            </div>
          ))}
        </fieldset>
        {uniqueUnits.length > 0 && (
          <fieldset>
            <legend>Which of these did you learn?</legend>
            {uniqueUnits.map((u) => (
              <label key={u.id} className={u.selectable ? undefined : 'muted'}>
                <input type="checkbox" checked={u.selectable && unitIds.includes(u.id)} onChange={() => setUnitIds(toggleUnit(unitIds, u))} disabled={!u.selectable} />
                <span>
                  {u.title} <span className="muted">{u.note === null ? u.description : `(${u.note})`}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label>
          What did you learn?
          <textarea value={whatLearned} onChange={(e) => setWhatLearned(e.target.value)} maxLength={4000} rows={3} required />
        </label>
        <label>
          Source
          <input value={source} onChange={(e) => setSource(e.target.value)} maxLength={200} placeholder="Book, video, class…" required />
        </label>
        <div className="row">
          <label>
            Perceived difficulty
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label>
            Learning depth
            <select value={depth} onChange={(e) => setDepth(e.target.value)}>
              <option value="overview">Overview</option>
              <option value="working">Working</option>
              <option value="deep">Deep</option>
            </select>
          </label>
        </div>
        <label>
          Notes (optional)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </label>
        <div className="row">
          <button type="submit" disabled={submittableUnitIds(unitIds, uniqueUnits).length === 0}>
            Log learning
          </button>
          <Link to="/">Cancel</Link>
        </div>
      </form>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}
