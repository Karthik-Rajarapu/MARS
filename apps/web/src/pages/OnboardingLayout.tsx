import type { ReactNode } from 'react';

const STEPS = ['Sign in', 'Time zone', 'Exam'] as const;
/** F1 step 4: the model in four lines. */
const MODEL = ['Learn anywhere', 'Log what you studied', 'Prove it in short quizzes', 'Readiness grows from evidence, never from time'] as const;

/**
 * Shared frame for sign-in, registration and journey start (F1). Presentation only: each screen keeps its own logic.
 * Mars appears only on the planet and the screens' primary buttons.
 */
export function OnboardingLayout({ step, children }: { step: 1 | 2 | 3; children: ReactNode }) {
  return (
    <div className="onb">
      <aside className="onb-intro">
        <svg className="onb-planet" width="160" height="160" viewBox="0 0 160 160" aria-hidden="true" focusable="false">
          <circle cx="80" cy="80" r="79" />
          <circle cx="80" cy="80" r="60" />
          <circle cx="80" cy="80" r="41" />
          <circle className="onb-planet-body" cx="80" cy="80" r="26" />
        </svg>
        <p className="onb-brand">MARS</p>
        <p className="onb-tagline">Learn anywhere. Prove it. Retain it.</p>
        <ol className="onb-model">
          {MODEL.map((line, i) => (
            <li key={line}>
              <span className="onb-model-number" aria-hidden="true">
                {i + 1}
              </span>
              {line}
            </li>
          ))}
        </ol>
      </aside>

      <div className="onb-panel">
        <section className="card onb-card">
          <ol className="onb-steps" aria-label="Setup steps">
            {STEPS.map((label, i) => {
              const n = i + 1;
              const state = n < step ? 'done' : n === step ? 'current' : 'upcoming';
              return (
                <li key={label} className={`label onb-step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
                  {state === 'done' ? <TickIcon size={12} /> : <span aria-hidden="true">{n}</span>}
                  {label}
                  {state === 'done' && <span className="visually-hidden"> (done)</span>}
                </li>
              );
            })}
          </ol>
          {children}
        </section>
      </div>
    </div>
  );
}

/** Sand notice with an info icon. §5: errors and notices are ink on sand, never red. */
export function OnbNotice({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <p className="onb-notice" role={alert ? 'alert' : undefined}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </svg>
      <span>{children}</span>
    </p>
  );
}

export function ArrowIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function TickIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
