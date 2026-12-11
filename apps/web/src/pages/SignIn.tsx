import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth.tsx';

export function SignIn() {
  const auth = useAuth();
  const [subject, setSubject] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await auth.signIn(subject);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (auth.config.authMode === 'oidc') {
    return (
      <section className="card">
        <h1>Sign in</h1>
        {auth.sessionExpired && <p className="muted">Your session expired. Sign in again to continue where you left off.</p>}
        <p>MARS turns what you study into proven, lasting knowledge.</p>
        <button onClick={() => void auth.signIn()}>Sign in</button>
      </section>
    );
  }
  return (
    <section className="card">
      <h1>Sign in (development)</h1>
      {auth.sessionExpired && <p className="muted">Your session expired. Sign in again to continue where you left off.</p>}
      <p className="muted">This server runs in development mode. Pick any test name; each name is a separate student.</p>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Test student name
          <input value={subject} onChange={(e) => setSubject(e.target.value.toLowerCase())} pattern="[a-z0-9_\-]{3,40}" required />
        </label>
        <button type="submit">Sign in</button>
      </form>
      {error !== null && <p className="error">{error}</p>}
    </section>
  );
}
