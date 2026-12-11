import { CURVE_DAYS, type CurveDay } from '../units.ts';
import './DashboardVisuals.css';

/**
 * Hero illustration: a forgetting curve that is restored at each review on the 1/3/7/21 ladder, each drop gentler than
 * the last. Illustrative, not data: the curve shape is fixed. The only data is the optional highlight, whose point is
 * snapped by `nextReviewPoint` (visual only) and whose label comes from the server's nextReviewOn.
 */

const W = 280;
const H = 200;
const LEFT = 12;
const RIGHT = W - 16;
const TOP = 34;
const BASE = 160; // the axis
const LAST_DAY = 27;
/** Memory stability after learning and after each review: larger means a gentler decay (illustrative). */
const STABILITY = [1, 3.2, 9, 40, 120] as const;
const FLOOR = 0.25;

/** A compressed day axis, so Day 1 and Day 3 are not crowded against Day 0. */
const x = (day: number) => LEFT + (Math.log1p(day) / Math.log1p(LAST_DAY)) * (RIGHT - LEFT);
const y = (memory: number) => BASE - 8 - ((memory - FLOOR) / (1 - FLOOR)) * (BASE - 8 - TOP);

function curvePath(): string {
  const reviews = [0, ...CURVE_DAYS, LAST_DAY];
  let d = `M ${x(0).toFixed(1)} ${y(1).toFixed(1)}`;
  for (let i = 0; i < reviews.length - 1; i++) {
    const from = reviews[i]!;
    const to = reviews[i + 1]!;
    const steps = 24;
    for (let s = 1; s <= steps; s++) {
      const t = from + ((to - from) * s) / steps;
      d += ` L ${x(t).toFixed(1)} ${y(Math.exp(-(t - from) / STABILITY[i]!)).toFixed(1)}`;
    }
    if (to !== LAST_DAY) d += ` L ${x(to).toFixed(1)} ${y(1).toFixed(1)}`; // the review restores memory
  }
  return d;
}

const CURVE = curvePath();

export function ForgettingCurveGraphic({ highlightDay, highlightLabel }: { highlightDay?: CurveDay; highlightLabel?: string }) {
  const label =
    highlightDay === undefined
      ? 'Spaced repetition: memory fades after each review and is restored on day 1, 3, 7 and 21, each time more slowly.'
      : `Spaced repetition: reviews on day 1, 3, 7 and 21. ${highlightLabel ?? ''}`.trim();
  const hx = highlightDay === undefined ? 0 : x(highlightDay);
  const anchor = hx > W - 60 ? 'end' : hx < 60 ? 'start' : 'middle';
  return (
    <svg className="fc-graphic" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <line className="fc-axis" x1={LEFT} y1={BASE} x2={RIGHT} y2={BASE} />
      {CURVE_DAYS.map((day) => (
        <g key={day}>
          <line className="fc-tick" x1={x(day)} y1={BASE} x2={x(day)} y2={BASE + 5} />
          <text className="fc-tick-label" x={x(day)} y={BASE + 20} textAnchor="middle">
            {day}d
          </text>
          <line className="fc-guide" x1={x(day)} y1={y(1)} x2={x(day)} y2={BASE} />
        </g>
      ))}
      <path className="fc-curve" d={CURVE} />
      {CURVE_DAYS.map((day) =>
        day === highlightDay ? null : <circle key={day} className="fc-dot" cx={x(day)} cy={y(1)} r="3.5" />,
      )}
      {highlightDay !== undefined && (
        <g className="fc-highlight">
          <circle className="fc-halo" cx={hx} cy={y(1)} r="11" />
          <circle className="fc-dot" cx={hx} cy={y(1)} r="6" />
          {highlightLabel !== undefined && (
            <text className="fc-next" x={anchor === 'end' ? hx + 6 : anchor === 'start' ? hx - 6 : hx} y={y(1) - 18} textAnchor={anchor}>
              {highlightLabel}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}
