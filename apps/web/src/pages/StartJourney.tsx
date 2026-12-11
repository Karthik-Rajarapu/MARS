import { useEffect, useState, type FormEvent } from 'react';
import type { ExamList } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { attemptDateBounds, localToday } from '../format.ts';
import { ArrowIcon, OnboardingLayout, OnbNotice, TickIcon } from './OnboardingLayout.tsx';

/** JRN-01: choose an exam and an attempt date. */
export function StartJourney({ onStarted }: { onStarted: () => Promise<void> }) {
  const { api } = useAuth();
  const [exams, setExams] = useState<ExamList['exams']>([]);
  const [examId, setExamId] = useState('');
  const [attemptOn, setAttemptOn] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Q-53: this page has no server date, so the bounds use the browser's local date; the server check is the authority.
  const bounds = attemptDateBounds(localToday());

  useEffect(() => {
    api
      .get<ExamList>('/exams')
      .then((r) => {
        setExams(r.exams);
        setExamId(r.exams[0]?.id ?? '');
      })
      .catch((e: Error) => setError(e.message));
  }, [api]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await api.post('/journeys', { examId, attemptOn });
      await onStarted();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <OnboardingLayout step={2}>
      <h1 className="onb-title">Start your exam journey</h1>
      <p className="onb-text">
        MARS works like this: learn anywhere, log it, prove it in short quizzes, and your readiness grows from what you demonstrate.
      </p>
      <form className="onb-form" onSubmit={(e) => void submit(e)}>
        <div className="onb-field">
          <span className="onb-field-label" id="onb-exam-label">
            Exam
          </span>
          <div className="onb-exams" role="radiogroup" aria-labelledby="onb-exam-label">
            {exams.map((x) => (
              <label className="onb-exam" key={x.id}>
                <input type="radio" className="visually-hidden" name="exam" value={x.id} checked={examId === x.id} onChange={() => setExamId(x.id)} required />
                <span className="onb-exam-text">
                  <span className="onb-exam-name">{x.name}</span>
                  <span className="onb-exam-syllabus">{x.syllabusLabel}</span>
                </span>
                <span className="onb-exam-tick" aria-hidden="true">
                  <TickIcon size={14} />
                </span>
              </label>
            ))}
          </div>
        </div>
        <label className="onb-field">
          <span className="onb-field-label">Exam attempt date</span>
          <input type="date" min={bounds.min} max={bounds.max} value={attemptOn} onChange={(e) => setAttemptOn(e.target.value)} required />
        </label>
        <button type="submit" className="onb-primary" disabled={examId === ''}>
          Start
          <ArrowIcon />
        </button>
      </form>
      {error !== null && <OnbNotice alert>{error}</OnbNotice>}
    </OnboardingLayout>
  );
}
