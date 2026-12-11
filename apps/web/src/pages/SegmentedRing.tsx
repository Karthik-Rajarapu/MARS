import { useId } from 'react';
import { RING_CIRCUMFERENCE, RING_RADIUS, RING_SIZE, RING_STROKE, RingCentre, RingFrame, RingTrack, useDrawIn } from './RingGauge.tsx';

export interface RingSegment {
  readonly key: string;
  readonly count: number;
  /** CSS class that sets the segment's stroke. */
  readonly className: string;
  /** Native tooltip with the exact value. */
  readonly title: string;
}

/**
 * The same ring as RingGauge, split into segments by count, from 12 o'clock clockwise. Round caps with a small gap
 * between segments; a segment too short for its caps is drawn as a dot. A mask drawn in with stroke-dashoffset
 * reveals the segments on load. `total` 0 is the empty state: a dashed track and "0".
 */
export function SegmentedRing({ segments, centreLabel, ariaLabel }: { segments: readonly RingSegment[]; centreLabel: string; ariaLabel: string }) {
  const drawn = useDrawIn();
  const maskId = useId();
  const c = RING_SIZE / 2;
  const total = segments.reduce((sum, s) => sum + s.count, 0);
  const shown = segments.filter((s) => s.count > 0);
  const gap = shown.length > 1 ? RING_STROKE + 3 : 0;
  let start = 0;
  return (
    <RingFrame label={ariaLabel}>
      <RingTrack empty={total === 0} />
      {total > 0 && (
        <>
          <mask id={maskId}>
            <circle
              className="ring-mask"
              cx={c}
              cy={c}
              r={RING_RADIUS}
              transform={`rotate(-90 ${c} ${c})`}
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={drawn ? 0 : RING_CIRCUMFERENCE}
            />
          </mask>
          <g mask={`url(#${maskId})`} transform={`rotate(-90 ${c} ${c})`}>
            {shown.map((s) => {
              const length = (s.count / total) * RING_CIRCUMFERENCE;
              const visible = shown.length === 1 ? RING_CIRCUMFERENCE : Math.max(0.01, length - gap);
              const offset = -(start + gap / 2);
              start += length;
              return (
                <circle
                  key={s.key}
                  className={`ring-segment ${s.className}`}
                  cx={c}
                  cy={c}
                  r={RING_RADIUS}
                  strokeDasharray={`${visible} ${RING_CIRCUMFERENCE}`}
                  strokeDashoffset={offset}
                  strokeLinecap={shown.length === 1 ? 'butt' : 'round'}
                >
                  <title>{s.title}</title>
                </circle>
              );
            })}
          </g>
        </>
      )}
      <RingCentre value={String(total)} label={centreLabel} />
    </RingFrame>
  );
}
