import { useEffect, useState, type FormEvent } from 'react';
import type { ExamList } from '@mars/contracts';
import { useAuth } from '../auth.tsx';

/** JRN-01: choose an exam and an attempt date. */
export function StartJourney({ onStarted }: { onStarted: () => Promise<void> }) {
  const { api } = useAuth();
  const [exams, setExams] = useState<ExamList['exams']>([]);
  const [examId, setExamId] = useState('');
  const [attemptOn, setAttemptOn] = useState('');
  const [error, setError] = useState<string | null>(null);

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
    <section className="card">
      <h1>Start your exam journey</h1>
      <p>
        MARS works like this: learn anywhere, log it, prove it in short quizzes, and your readiness grows from what you demonstrate.
      </p>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Exam
          <select value={examId} onChange={(e) => setExamId(e.target.value)} required>
            {exams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.syllabusLabel})
              </option>
            ))}
          </select>
        </label>
        <label>
          Exam attempt date
          <input type="date" value={attemptOn} onChange={(e) => setAttemptOn(e.target.value)} required />
        </label>
        <button type="submit" disabled={examId === ''}>
          Start
        </button>
      </form>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}
