import { useState, type FormEvent } from 'react';

const USERNAME_RULE = 'Username must be 3–40 characters: a–z, 0–9, - or _';
import { useAuth } from '../auth.tsx';
import { ArrowIcon, OnboardingLayout, OnbNotice } from './OnboardingLayout.tsx';

export function SignIn() {
  const auth = useAuth();
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await auth.signIn(username);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const expired = auth.sessionExpired && <OnbNotice>Your session expired. Sign in again to continue where you left off.</OnbNotice>;

  if (auth.config.authMode === 'oidc') {
    return (
      <OnboardingLayout step={1}>
        <h1 className="onb-title">Sign in</h1>
        {expired}
        <p className="onb-text">MARS turns what you study into proven, lasting knowledge.</p>
        <button className="onb-primary" onClick={() => void auth.signIn()}>
          Sign in
          <ArrowIcon />
        </button>
      </OnboardingLayout>
    );
  }
  return (
    <OnboardingLayout step={1}>
      <h1 className="onb-title">Demo sign-in</h1>
      {expired}
      <p className="onb-text">This server runs in development mode. Pick any username; each username is a separate student.</p>
      <form className="onb-form" onSubmit={(e) => void submit(e)}>
        <label className="onb-field">
          <span className="onb-field-label">Username</span>
          <input
            value={username}
            onChange={(e) => {
              e.target.setCustomValidity('');
              setUsername(e.target.value.toLowerCase());
            }}
            onInvalid={(e) => e.currentTarget.setCustomValidity(e.currentTarget.validity.valueMissing ? 'Enter a username' : USERNAME_RULE)}
            pattern="[a-z0-9_\-]{3,40}"
            required
            name="username"
            autoComplete="username"
            placeholder="e.g. karthik_r"
            aria-label="Username"
            aria-describedby="onb-name-hint"
          />
          <span className="onb-hint" id="onb-name-hint">
            3–40 characters: a–z, 0–9, - or _
          </span>
        </label>
        <button type="submit" className="onb-primary">
          Sign in
          <ArrowIcon />
        </button>
      </form>
      {error !== null && <OnbNotice alert>{error}</OnbNotice>}
    </OnboardingLayout>
  );
}
