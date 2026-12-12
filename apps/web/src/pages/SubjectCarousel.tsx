import { useEffect, useRef, useState, type CSSProperties, type FocusEvent } from 'react';
import { carouselLayout, frontIndex, shortestTurn, type SubjectCard } from '../subject-cards.ts';

/** One full turn (Q-54). */
const TURN_MS = 40_000;
/** How long a focused card takes to come round to the front. */
const FOCUS_TURN_MS = 450;
/** How often the front ("active") card is re-checked: a class change only, never a React render. */
const ACTIVE_CHECK_MS = 250;

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia(REDUCED_MOTION);
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/**
 * The subjects as a CSS 3D ring (Q-54). Each card is a real button whose accessible name carries what it shows; only
 * the decorative layers are aria-hidden. The ring turns with the Web Animations API (transform only, no React render per
 * frame) and pauses on hover, on keyboard focus inside it, and off-screen. A focused card is turned to the front.
 * Under prefers-reduced-motion it is a static grid.
 */
export function SubjectCarousel({ cards, onOpen }: { cards: readonly SubjectCard[]; onOpen: (card: SubjectCard) => void }) {
  const layout = carouselLayout(usePrefersReducedMotion());
  if (layout === 'grid') {
    return (
      <ul className="subj-grid" aria-label="Subjects">
        {cards.map((card) => (
          <li key={card.chapterId}>
            <CardButton card={card} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    );
  }
  return <Ring cards={cards} onOpen={onOpen} />;
}

function Ring({ cards, onOpen }: { cards: readonly SubjectCard[]; onOpen: (card: SubjectCard) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // Imperative handles for the event handlers below; set up by the effect.
  const control = useRef<{ focusCard: (i: number) => void; setPaused: (reason: 'hover' | 'focus', on: boolean) => void } | null>(null);
  const count = cards.length;

  useEffect(() => {
    const ringEl = ring.current;
    const stageEl = stage.current;
    if (ringEl === null || stageEl === null || count === 0 || typeof ringEl.animate !== 'function') return;

    // The ring turns by -angle: card i faces the front when angle = i × 360/count.
    const animation = ringEl.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-360deg)' }], {
      duration: TURN_MS,
      iterations: Infinity,
      easing: 'linear',
    });
    const angle = () => ((Number(animation.currentTime ?? 0) % TURN_MS) / TURN_MS) * 360;
    const setAngle = (deg: number) => {
      animation.currentTime = ((((deg % 360) + 360) % 360) / 360) * TURN_MS;
    };

    // Every button is set each time, so a reorder after a refetch never leaves two cards marked active.
    const markActive = () => {
      const front = frontIndex(angle(), count);
      buttons.current.forEach((el, j) => el?.classList.toggle('is-active', j === front));
    };
    markActive();
    const activeTimer = setInterval(markActive, ACTIVE_CHECK_MS);

    const paused = { hover: false, focus: false, offscreen: false };
    const apply = () => {
      if (paused.hover || paused.focus || paused.offscreen) animation.pause();
      else animation.play();
    };

    let tween = 0;
    // Turns the paused ring so card i faces the front exactly (an angle that is a multiple of 360/count).
    const turnTo = (i: number) => {
      cancelAnimationFrame(tween);
      const from = angle();
      const turn = shortestTurn(from, (i * 360) / count);
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / FOCUS_TURN_MS);
        const eased = 1 - (1 - t) ** 3;
        setAngle(from + turn * eased);
        markActive();
        if (t < 1) tween = requestAnimationFrame(step);
      };
      tween = requestAnimationFrame(step);
    };
    control.current = {
      focusCard: turnTo,
      setPaused: (reason, on) => {
        paused[reason] = on;
        // Hover pauses the ring exactly where it is, with no snapping. Only keyboard focus turns a card to the front
        // (focusCard); on load the ring rests at angle 0, card 0 exactly at the front.
        apply();
      },
    };

    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(([entry]) => {
            paused.offscreen = !(entry?.isIntersecting ?? true);
            apply();
          });
    observer?.observe(stageEl);

    return () => {
      control.current = null;
      observer?.disconnect();
      clearInterval(activeTimer);
      cancelAnimationFrame(tween);
      animation.cancel();
    };
  }, [count]);

  const step = 360 / Math.max(1, count);
  return (
    <div
      ref={stage}
      className="subj-stage"
      role="group"
      aria-label="Subjects"
      onMouseEnter={() => control.current?.setPaused('hover', true)}
      onMouseLeave={() => control.current?.setPaused('hover', false)}
      onFocus={() => control.current?.setPaused('focus', true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) control.current?.setPaused('focus', false);
      }}
    >
      <div className="subj-floor" aria-hidden="true" />
      <div className="subj-tilt">
        <div ref={ring} className="subj-ring">
          {cards.map((card, i) => (
            <CardButton
              key={card.chapterId}
              card={card}
              onOpen={onOpen}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              style={{ transform: `rotateY(${i * step}deg) translateZ(var(--subj-radius))` }}
              onFocus={(e) => {
                // Keyboard focus only: a mouse click also focuses the button, but it opens Progress without turning
                // the ring (:focus-visible matches keyboard focus, not a click).
                if (e.currentTarget.matches(':focus-visible')) control.current?.focusCard(i);
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function CardButton({
  card,
  onOpen,
  ref,
  style,
  onFocus,
}: {
  card: SubjectCard;
  onOpen: (card: SubjectCard) => void;
  ref?: (el: HTMLButtonElement | null) => void;
  style?: CSSProperties;
  onFocus?: (e: FocusEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button ref={ref} type="button" className="subj-card" style={style} aria-label={card.accessibleName} onClick={() => onOpen(card)} onFocus={onFocus}>
      <span className="subj-label">SUBJECT {card.number}</span>
      <span className="subj-title">{card.title}</span>
      {card.assessed ? (
        <>
          <span className="subj-readiness">{card.readiness}</span>
          <span className="subj-bars">
            {card.bars.map((bar) => (
              <span key={bar.label} className="subj-bar-row">
                <span className="subj-bar-head">
                  <span>{bar.label}</span>
                  <span className="subj-bar-value">{bar.value}</span>
                </span>
                <span className="subj-bar">
                  <span style={{ width: `${Math.min(100, Math.max(0, bar.fraction * 100))}%` }} />
                </span>
              </span>
            ))}
          </span>
          {/* One line, cut with an ellipsis; the full name is in the tooltip and the button's accessible name. */}
          {card.weakest !== null && (
            <span className="subj-weakest" title={card.weakest}>
              Weakest: {card.weakest}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="subj-status">{card.status}</span>
          {/* Empty tracks only: a subject that is not assessed never shows a number or a fill (DESIGN §4). */}
          <span className="subj-bars">
            <span className="subj-bar subj-bar-empty" />
            <span className="subj-bar subj-bar-empty" />
            <span className="subj-bar subj-bar-empty" />
          </span>
        </>
      )}
      <span className="subj-footer">{card.footer}</span>
    </button>
  );
}
