import { useState } from 'react';
import type { DemoClockAdvanceResponse } from '@mars/contracts';
import { useAuth } from '../auth.tsx';
import { shouldShowDemoClock } from '../demo-clock.ts';

/**
 * Dev-only "Next day" button for stage demos (A-01). Rendered only when the server's public config enables the demo
 * clock; it moves the server's clock forward one whole day, then asks the page to reload what it shows.
 */
export function DemoClockButton({ onAdvanced }: { onAdvanced: () => void }) {
  const { api, config } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!shouldShowDemoClock(config)) return null;

  const advance = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post<DemoClockAdvanceResponse>('/dev/clock/advance', { days: 1 });
      onAdvanced();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="demo-chip" title="Demo clock: moves the server's date forward one day.">
      <span className="label">Demo</span>
      <button className="link demo-next" disabled={busy} onClick={() => void advance()}>
        Next day →
      </button>
      {error !== null && <span className="error"> {error}</span>}
    </div>
  );
}
