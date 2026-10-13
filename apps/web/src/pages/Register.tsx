import { useState } from 'react';
import { useAuth } from '../auth.tsx';
import { browserTimeZone } from '../format.ts';

/** First sign-in: record the student's timezone, which defines their local day (A-01, D-27). */
export function Register({ onDone }: { onDone: () => Promise<void> }) {
  const auth = useAuth();
  const [error, setError] = useState<string | null>(null);
  const timezone = browserTimeZone();

  const register = async () => {
    try {
      await auth.api.post('/me', { timezone });
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="card">
      <h1>Welcome to MARS</h1>
      <p>
        Your days will follow the <strong>{timezone}</strong> time zone. Reviews and daily quizzes are scheduled by your local
        calendar day. This cannot be changed later in this version.
      </p>
      <button onClick={() => void register()}>Continue</button>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}
