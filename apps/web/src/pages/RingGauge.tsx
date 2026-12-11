import { useEffect, useState, type ReactNode } from 'react';
import './DashboardVisuals.css';

export const RING_SIZE = 120;
export const RING_STROKE = 10;
export const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** False on the first paint and true right after, so a stroke-dashoffset transition draws the arc in (≤ 600 ms, CSS). */
export function useDrawIn(): boolean {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return drawn;
}

/** The centre text of a ring: a large value and a small label. */
export function RingCentre({ value, label }: { value: string; label: string }) {
  const c = RING_SIZE / 2;
  return (
    <>
      <text className="ring-value" x={c} y={c + 4} textAnchor="middle">
        {value}
      </text>
      <text className="ring-label" x={c} y={c + 22} textAnchor="middle">
        {label}
      </text>
    </>
  );
}

/** A ring's track: solid when there is data, dashed when there is none yet. */
export function RingTrack({ empty }: { empty: boolean }) {
  const c = RING_SIZE / 2;
  return <circle className={empty ? 'ring-track ring-track-empty' : 'ring-track'} cx={c} cy={c} r={RING_RADIUS} />;
}

export function RingFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg className="ring" width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} role="img" aria-label={label}>
      {children}
    </svg>
  );
}

/**
 * A progress ring for a 0–1 value, from 12 o'clock clockwise. `value` null is the empty state: a dashed track, no arc
 * and "—". It only ever shows the value it is given (never a placeholder).
 */
export function RingGauge({ value, label, ariaLabel }: { value: number | null; label: string; ariaLabel: string }) {
  const drawn = useDrawIn();
  const c = RING_SIZE / 2;
  const clamped = value === null || !Number.isFinite(value) ? null : Math.min(1, Math.max(0, value));
  const target = clamped === null ? RING_CIRCUMFERENCE : RING_CIRCUMFERENCE * (1 - clamped);
  return (
    <RingFrame label={ariaLabel}>
      <RingTrack empty={clamped === null} />
      {clamped !== null && clamped > 0 && (
        <circle
          className="ring-arc"
          cx={c}
          cy={c}
          r={RING_RADIUS}
          transform={`rotate(-90 ${c} ${c})`}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={drawn ? target : RING_CIRCUMFERENCE}
        />
      )}
      <RingCentre value={clamped === null ? '—' : `${Math.round(clamped * 100)}%`} label={label} />
    </RingFrame>
  );
}
