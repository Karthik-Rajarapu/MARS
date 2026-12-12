import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { LogLearningResponse, LogSuggestResponse, SyllabusView } from '@mars/contracts';
import { ApiError } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { COMING_SOON, loggedOutcomeLine, pickerUnits, submittableUnitIds, suggestionNotice, suggestionSubmission, toggleSuggestion, toggleUnit } from '../log-picker.ts';

/**
 * LOG-01: the student types what they studied and picks from suggested units (Q-41), or browses the official syllabus
 * (D-25). A section of the one-page home (Q-56): the home page loads the syllabus once and passes it in; after a log the
 * confirmation stays here and the page refreshes its data (onLogged). onReset remounts this form with a new key, which
 * also gives it a new idempotency key (D-09 §3.4), for "Log more learning" and "Clear".
 */
export function LogLearningSection({
  number,
  syllabus,
  syllabusError,
  onLogged,
  onReset,
  onToDashboard,
}: {
  number: string;
  syllabus: SyllabusView | null;
  syllabusError: string | null;
  onLogged: () => void;
  onReset: () => void;
  onToDashboard: () => void;
}) {
  const { api } = useAuth();
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<LogSuggestResponse['suggestions'] | null>(null);
  const [suggestSource, setSuggestSource] = useState<LogSuggestResponse['source'] | null>(null);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [browsing, setBrowsing] = useState(false);
  const [whatLearned, setWhatLearned] = useState('');
  const [difficulty, setDifficulty] = useState('medium');
  const [depth, setDepth] = useState('working');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Suggest failures are shown in Step 1, next to the input; syllabus and submit errors stay in the bottom notice.
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [done, setDone] = useState<LogLearningResponse | null>(null);
  // One key per form, reused on retries, so a double submit is recorded once (D-09 §3.4).
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);
  const shownError = error ?? syllabusError;

  const toggle = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const uniqueUnits = pickerUnits(syllabus, topicIds);
  // Both ways of choosing end in the same existing log command; only where topics and units come from differs.
  const fromSuggestions = browsing ? null : suggestionSubmission(suggestions ?? [], pickedIds);
  const chosenUnitIds = fromSuggestions?.learningUnitIds ?? submittableUnitIds(unitIds, uniqueUnits);

  const suggest = async () => {
    setError(null);
    setSuggestError(null);
    try {
      const res = await api.post<LogSuggestResponse>('/journey/log/suggest', { text: text.trim() });
      setSuggestions(res.suggestions);
      setSuggestSource(res.source);
      setPickedIds([]);
      if (whatLearned.trim() === '') setWhatLearned(text.trim());
    } catch (e) {
      setSuggestError((e as Error).message);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      const body = {
        topicIds: fromSuggestions?.topicIds ?? topicIds,
        learningUnitIds: chosenUnitIds,
        // Q-48: the description is optional extra context; source is not asked.
        ...(whatLearned.trim() === '' ? {} : { whatLearned }),
        perceivedDifficulty: difficulty,
        depth,
        ...(notes.trim() === '' ? {} : { notes }),
      };
      setDone(await api.post<LogLearningResponse>('/journey/learning-sessions', body, { 'idempotency-key': idempotencyKey }));
      // Q-56: refresh the dashboard, readiness and progress on the page (LOG-04: logging never changes readiness itself).
      onLogged();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 423 ? "You've got 3 quizzes waiting. Clear one to keep logging new learning. This protects what you've already learned." : (e as Error).message);
    }
  };

  const header = (
    <header className="log-header">
      <p className="sec-tag" aria-hidden="true">
        {number} · LOG LEARNING
      </p>
      <h2 id="log-title" className="sec-title">
        Log learning
      </h2>
      <p className="log-intro sec-sub">Tell MARS what you studied. Your first review is scheduled from it.</p>
      {syllabus !== null && (
        <p className="log-source">
          {syllabus.label}. {syllabus.sourceNote}
        </p>
      )}
    </header>
  );

  if (done !== null) {
    return (
      <>
        {header}
        <div className="card log-done" role="status">
          <span className="log-done-icon">
            <TickIcon size={26} />
          </span>
          <h3>Learning logged</h3>
          <ul className="log-done-units">
            {done.units.map((u) => (
              <li key={u.learningUnitId}>
                <span className="log-done-title">{u.title}</span>
                <span className="log-done-when">
                  <CalendarIcon />
                  {loggedOutcomeLine(u)}
                </span>
              </li>
            ))}
          </ul>
          {/* LOG-04: logging never changes readiness; F3: nothing is required today because of a log. */}
          <p className="log-done-note">
            <InfoIcon />
            Readiness will update after you prove it in a quiz. Nothing is required today because of this log.
          </p>
          <div className="log-done-actions">
            <button type="button" className="log-pill" onClick={onReset}>
              Log more learning
            </button>
            <button type="button" className="secondary log-pill" onClick={onToDashboard}>
              Back to dashboard
            </button>
          </div>
        </div>
      </>
    );
  }

  // Step 1 is hidden while browsing, so the later steps are numbered from it.
  const step = (n: number) => (browsing ? n - 1 : n);
  const notice = suggestions !== null ? suggestionNotice(suggestSource) : null;

  return (
    <>
      {header}

      <form className="log-form" onSubmit={(e) => void submit(e)}>
        {!browsing && (
          <section className="card log-step" aria-labelledby="log-step-text">
            <StepHead n={1} id="log-step-text" title="What did you study today?" />
            <div className="log-suggest-row">
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="e.g. dijkstra and bellman ford" aria-labelledby="log-step-text" />
              <button type="button" className="log-suggest" onClick={() => void suggest()} disabled={text.trim() === ''}>
                <SparkleIcon />
                Suggest
              </button>
            </div>
            {suggestError !== null && (
              // §5: ink on a raised surface, never red.
              <p className="notice log-suggest-error" role="alert">
                <InfoIcon />
                {suggestError}
              </p>
            )}
            {/* Q-41, D-18: say when the text was sent to Gemini. */}
            {notice !== null && <p className="log-hint">{notice}</p>}
            {suggestions !== null && suggestions.length === 0 && <p className="log-hint">No matches. Try other words, or browse the syllabus instead.</p>}
          </section>
        )}

        <section className="card log-step" aria-labelledby="log-step-topics">
          <StepHead n={step(2)} id="log-step-topics" title="Pick the topics you covered">
            <button type="button" role="switch" aria-checked={browsing} className="log-switch" onClick={() => setBrowsing(!browsing)}>
              <span>Browse the syllabus instead</span>
              <span className="log-switch-track" aria-hidden="true">
                <span className="log-switch-thumb" />
              </span>
            </button>
          </StepHead>

          {!browsing && suggestions === null && <p className="log-empty">Type what you studied and press Suggest, or browse the syllabus.</p>}
          {!browsing && suggestions !== null && suggestions.length > 0 && (
            <div className="log-options" role="group" aria-labelledby="log-step-topics">
              {/* Q-39: the server's loggable flag decides; a non-loggable unit is shown but never selectable. */}
              {suggestions.map((s) => (
                <OptionRow
                  key={s.unitId}
                  checked={s.loggable && pickedIds.includes(s.unitId)}
                  disabled={!s.loggable}
                  onChange={() => setPickedIds(toggleSuggestion(pickedIds, s))}
                  pill={s.loggable ? null : capitalize(COMING_SOON)}
                >
                  <span className="log-path">
                    {s.chapterTitle}
                    <span className="log-sep"> › </span>
                    {s.topicTitles.join(', ')}
                    <span className="log-sep"> › </span>
                    {s.title}
                  </span>
                </OptionRow>
              ))}
            </div>
          )}

          {browsing && (
            <>
              {syllabus?.chapters.map((c) => (
                <div className="log-chapter" key={c.id} role="group" aria-label={c.title}>
                  <p className="label">{c.title}</p>
                  <div className="log-options">
                    {c.topics.map((t) => (
                      <OptionRow
                        key={t.id}
                        checked={topicIds.includes(t.id)}
                        disabled={t.learningUnits.length === 0}
                        onChange={() => setTopicIds(toggle(topicIds, t.id))}
                        pill={t.learningUnits.length === 0 ? 'Not available yet' : null}
                      >
                        <span>{t.title}</span>
                      </OptionRow>
                    ))}
                  </div>
                </div>
              ))}
              {uniqueUnits.length > 0 && (
                <div className="log-units" role="group" aria-labelledby="log-units-head">
                  <h4 className="log-subhead" id="log-units-head">
                    Which of these did you learn?
                  </h4>
                  <div className="log-options">
                    {uniqueUnits.map((u) => (
                      <OptionRow
                        key={u.id}
                        checked={u.selectable && unitIds.includes(u.id)}
                        disabled={!u.selectable}
                        onChange={() => setUnitIds(toggleUnit(unitIds, u))}
                        pill={u.note === null ? null : capitalize(u.note)}
                      >
                        <span className="log-unit">
                          <span className="log-unit-title">{u.title}</span>
                          {u.note === null && <span className="log-unit-desc">{u.description}</span>}
                        </span>
                      </OptionRow>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        <section className="card log-step" aria-labelledby="log-step-details">
          <StepHead n={step(3)} id="log-step-details" title="Details" />
          <div className="log-details">
            <label className="log-field">
              <span className="log-field-label">
                What did you learn? <span className="log-optional">(optional)</span>
              </span>
              {/* Q-48: optional extra context, never required. */}
              <textarea value={whatLearned} onChange={(e) => setWhatLearned(e.target.value)} maxLength={4000} rows={4} />
            </label>
            <div className="log-details-side">
              <Segmented
                name="difficulty"
                label="Difficulty"
                value={difficulty}
                onChange={setDifficulty}
                options={[
                  ['easy', 'Easy'],
                  ['medium', 'Medium'],
                  ['hard', 'Hard'],
                ]}
              />
              <Segmented
                name="depth"
                label="Depth"
                value={depth}
                onChange={setDepth}
                options={[
                  ['overview', 'Overview'],
                  ['working', 'Working'],
                  ['deep', 'Deep'],
                ]}
              />
              <label className="log-field">
                <span className="log-field-label">
                  Notes <span className="log-optional">(optional)</span>
                </span>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
              </label>
            </div>
          </div>
        </section>

        <div className="log-submit">
          <button type="submit" className="log-pill" disabled={chosenUnitIds.length === 0}>
            <SaveIcon />
            Log learning
          </button>
          {/* Q-56: there is no page to go back to, so this resets the form. */}
          <button type="button" className="link log-cancel" onClick={onReset}>
            Clear
          </button>
        </div>
        {shownError !== null && (
          // §5: errors, including the debt lock (LOG-05), are ink on a raised surface, never red.
          <p className="notice log-error" role="alert">
            <InfoIcon />
            {shownError}
          </p>
        )}
      </form>
    </>
  );
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function StepHead({ n, id, title, children }: { n: number; id: string; title: string; children?: ReactNode }) {
  return (
    <div className="log-step-head">
      <span className="log-step-number" aria-hidden="true">
        {n}
      </span>
      <h3 id={id}>{title}</h3>
      {children}
    </div>
  );
}

function OptionRow({ checked, disabled, onChange, pill, children }: { checked: boolean; disabled: boolean; onChange: () => void; pill: string | null; children: ReactNode }) {
  return (
    <label className={disabled ? 'log-option is-disabled' : 'log-option'}>
      <input type="checkbox" className="visually-hidden" checked={checked} onChange={onChange} disabled={disabled} />
      <span className="log-check" aria-hidden="true">
        <TickIcon size={14} />
      </span>
      {children}
      {pill !== null && <span className="log-soon">{pill}</span>}
    </label>
  );
}

function Segmented({ name, label, value, onChange, options }: { name: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="log-field">
      <span className="log-field-label" id={`log-${name}-label`}>
        {label}
      </span>
      <div className="log-segments" role="radiogroup" aria-labelledby={`log-${name}-label`}>
        {options.map(([v, text]) => (
          <label className="log-segment" key={v}>
            <input type="radio" className="visually-hidden" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}

const svg = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;

function TickIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...svg} strokeWidth={3}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" {...svg} strokeWidth={1.75}>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      <path d="M19 16v4M17 18h4" />
    </svg>
  );
}

function SaveIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" {...svg} strokeWidth={1.75}>
      <path d="M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...svg} strokeWidth={1.75}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" {...svg} strokeWidth={1.75}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}
