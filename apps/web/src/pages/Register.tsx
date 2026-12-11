import { useState } from 'react';
import { useAuth } from '../auth.tsx';
import { browserTimeZone } from '../format.ts';
import { ArrowIcon, OnboardingLayout, OnbNotice } from './OnboardingLayout.tsx';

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
    <OnboardingLayout step={2}>
      <h1 className="onb-title">Welcome to MARS</h1>
      <div className="onb-timezone">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <div>
          <p className="label">Your local day</p>
          <p className="onb-timezone-value">{timezone}</p>
        </div>
      </div>
      <p className="onb-text">
        Your days will follow this time zone. Reviews and daily quizzes are scheduled by your local calendar day. This cannot be
        changed later in this version.
      </p>
      <button className="onb-primary" onClick={() => void register()}>
        Continue
        <ArrowIcon />
      </button>
      {error !== null && <OnbNotice alert>{error}</OnbNotice>}
    </OnboardingLayout>
  );
}
