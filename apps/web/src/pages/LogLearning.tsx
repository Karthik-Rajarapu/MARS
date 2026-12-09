import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LogLearningResponse, LogSuggestResponse, SyllabusView } from '@mars/contracts';
import { ApiError } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { shortDate } from '../format.ts';
import { COMING_SOON, pickerUnits, submittableUnitIds, suggestionNotice, suggestionSubmission, toggleSuggestion, toggleUnit } from '../log-picker.ts';

/** LOG-01: the student types what they studied and picks from suggested units (Q-41), or browses the official syllabus (D-25). */
export function LogLearningPage() {
  const { api } = useAuth();
  const navigate = useNavigate();
  const [syllabus, setSyllabus] = useState<SyllabusView | null>(null);
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<LogSuggestResponse['suggestions'] | null>(null);
  const [suggestSource, setSuggestSource] = useState<LogSuggestResponse['source'] | null>(null);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [browsing, setBrowsing] = useState(false);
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
  // Both ways of choosing end in the same existing log command; only where topics and units come from differs.
  const fromSuggestions = browsing ? null : suggestionSubmission(suggestions ?? [], pickedIds);
  const chosenUnitIds = fromSuggestions?.learningUnitIds ?? submittableUnitIds(unitIds, uniqueUnits);

  const suggest = async () => {
    setError(null);
    try {
      const res = await api.post<LogSuggestResponse>('/journey/log/suggest', { text: text.trim() });
      setSuggestions(res.suggestions);
      setSuggestSource(res.source);
      setPickedIds([]);
      if (whatLearned.trim() === '') setWhatLearned(text.trim());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const body = {
        topicIds: fromSuggestions?.topicIds ?? topicIds,
        learningUnitIds: chosenUnitIds,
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
        {!browsing && (
          <fieldset>
            <legend>What did you study today?</legend>
            <div className="row">
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="e.g. dijkstra and bellman ford" aria-label="What did you study today?" />
              <button type="button" onClick={() => void suggest()} disabled={text.trim() === ''}>
                Suggest
              </button>
            </div>
            {suggestions !== null && suggestionNotice(suggestSource) !== null && <p className="muted">{suggestionNotice(suggestSource)}</p>}
            {suggestions !== null && suggestions.length === 0 && <p className="muted">No matches. Try other words, or browse the syllabus instead.</p>}
            {suggestions?.map((s) => (
              <label key={s.unitId} className={s.loggable ? undefined : 'muted'}>
                <input type="checkbox" checked={s.loggable && pickedIds.includes(s.unitId)} onChange={() => setPickedIds(toggleSuggestion(pickedIds, s))} disabled={!s.loggable} />
                <span>
                  {s.chapterTitle} › {s.topicTitles.join(', ')} › {s.title}
                  {!s.loggable && <span className="muted"> ({COMING_SOON})</span>}
                </span>
              </label>
            ))}
            <button type="button" onClick={() => setBrowsing(true)}>
              Browse the syllabus instead
            </button>
          </fieldset>
        )}
        {browsing && (
          <>
            <button type="button" onClick={() => setBrowsing(false)}>
              Back to suggestions
            </button>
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
          </>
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
          <button type="submit" disabled={chosenUnitIds.length === 0}>
            Log learning
          </button>
          <Link to="/">Cancel</Link>
        </div>
      </form>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}
