import type { CSSProperties } from 'react';
import './MarsPlanet.css';

/**
 * Decorative planet for the onboarding brand panel (F1). Presentation only: SVG + CSS, no dependencies.
 *
 * Layout: the component keeps the previous illustration's 160×160 box so the heading below never moves; the art
 * (240×200 viewBox, centre 120,100) overflows into the panel's padding.
 * Layering, back to front: shadow, halo, back ring halves + satellites, sphere, front ring halves + satellites, particles.
 * Each satellite is drawn twice with the same animation, clipped to the back and front halves of its ring, so it passes
 * behind the sphere. Animations touch only transform and opacity, and freeze under prefers-reduced-motion (MarsPlanet.css).
 */

const CX = 120;
const CY = 100;
const R = 50;

interface Ring {
  readonly rx: number;
  readonly ry: number;
  readonly tilt: number; // degrees
  readonly period: number; // seconds per orbit
  readonly phase: number; // 0..1 of the orbit, so the frozen frame shows satellites spread out
}

const RINGS: readonly Ring[] = [
  { rx: 82, ry: 15, tilt: -9, period: 22, phase: 0.62 },
  { rx: 98, ry: 21, tilt: -17, period: 29, phase: 0.18 },
  { rx: 113, ry: 28, tilt: 9, period: 38, phase: 0.4 },
];

interface Particle {
  readonly left: number;
  readonly top: number;
  readonly size: number;
  readonly opacity: number;
  readonly dx: number;
  readonly dy: number;
  readonly duration: number;
  readonly delay: number;
  readonly cream: boolean;
}

/** Fixed seed: the same particles on every render and every load (no hydration or snapshot drift). */
function makeParticles(count: number, seed: number): Particle[] {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  const particles: Particle[] = [];
  for (let i = 0; i < count; i++) {
    // An annulus around the sphere, squashed to the art's 240×200 frame.
    const angle = next() * Math.PI * 2;
    const distance = 62 + next() * 48;
    const x = CX + Math.cos(angle) * distance;
    const y = CY + Math.sin(angle) * distance * 0.78;
    const duration = 9 + next() * 9;
    particles.push({
      left: x - 40, // art origin sits 40px left of and 20px above the component box
      top: y - 20,
      size: 1.5 + next() * 2.2,
      opacity: 0.35 + next() * 0.5,
      dx: (next() - 0.5) * 16,
      dy: -6 - next() * 12,
      duration,
      delay: -next() * duration,
      cream: i % 3 === 0,
    });
  }
  return particles;
}

const PARTICLES = makeParticles(20, 2027);

/** Half of a ring's ellipse in its un-tilted frame: the upper half is behind the sphere, the lower half in front. */
function arc(ring: Ring, half: 'back' | 'front'): string {
  return `M ${CX - ring.rx} ${CY} A ${ring.rx} ${ring.ry} 0 0 ${half === 'back' ? 1 : 0} ${CX + ring.rx} ${CY}`;
}

function RingLayer({ half }: { half: 'back' | 'front' }) {
  return (
    <svg className={`mp-art mp-rings-${half}`} viewBox="0 0 240 200" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`mp-ring-${half}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.08" />
          <stop offset="0.5" stopColor="var(--accent)" stopOpacity={half === 'front' ? 0.75 : 0.28} />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0.08" />
        </linearGradient>
        <clipPath id={`mp-clip-${half}`} clipPathUnits="userSpaceOnUse">
          <rect x="-20" y={half === 'back' ? CY - 100 : CY} width="280" height="100" />
        </clipPath>
        <radialGradient id={`mp-sat-glow-${half}`}>
          <stop offset="0" stopColor="#FFB27A" stopOpacity="0.9" />
          <stop offset="1" stopColor="#FFB27A" stopOpacity="0" />
        </radialGradient>
      </defs>
      {RINGS.map((ring) => {
        const sweep = ring.period / 2; // each axis runs there and back once per orbit
        const xStyle = {
          '--mp-rx': `${ring.rx}px`,
          animationDuration: `${sweep}s`,
          animationDelay: `${-ring.phase * ring.period}s`,
        } as CSSProperties;
        const yStyle = {
          '--mp-ry': `${ring.ry}px`,
          animationDuration: `${sweep}s`,
          animationDelay: `${-ring.phase * ring.period - ring.period / 4}s`,
        } as CSSProperties;
        return (
          <g key={ring.rx} transform={`rotate(${ring.tilt} ${CX} ${CY})`}>
            <path d={arc(ring, half)} fill="none" stroke={`url(#mp-ring-${half})`} strokeWidth="0.9" />
            <g clipPath={`url(#mp-clip-${half})`} opacity={half === 'back' ? 0.55 : 1}>
              <g className="mp-sat-x" style={xStyle}>
                <g className="mp-sat-y" style={yStyle}>
                  <circle cx={CX} cy={CY} r="6" fill={`url(#mp-sat-glow-${half})`} />
                  <circle cx={CX} cy={CY} r="1.9" fill="#FFF6EC" />
                </g>
              </g>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

function Sphere() {
  return (
    <svg className="mp-art" viewBox="0 0 240 200" aria-hidden="true" focusable="false">
      <defs>
        {/* Light from the top left: hot amber highlight → the Mars token → dark rust terminator lower right. */}
        <radialGradient id="mp-body" cx="0.34" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#FFD3A1" />
          <stop offset="0.16" stopColor="#F59A52" />
          <stop offset="0.42" stopColor="var(--accent)" />
          <stop offset="0.74" stopColor="#7E2C0D" />
          <stop offset="1" stopColor="#4A1A08" />
        </radialGradient>
        <radialGradient id="mp-crater" cx="0.42" cy="0.4" r="0.6">
          <stop offset="0" stopColor="#4A1A08" stopOpacity="0.55" />
          <stop offset="0.7" stopColor="#4A1A08" stopOpacity="0.2" />
          <stop offset="1" stopColor="#FFD3A1" stopOpacity="0.25" />
        </radialGradient>
        <linearGradient id="mp-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFB27A" stopOpacity="0.95" />
          <stop offset="0.55" stopColor="#FF8A3D" stopOpacity="0.15" />
          <stop offset="1" stopColor="#FF8A3D" stopOpacity="0" />
        </linearGradient>
        <clipPath id="mp-sphere-clip">
          <circle cx={CX} cy={CY} r={R} />
        </clipPath>
        {/* Soft dune patches: low-frequency noise turned into dark, sparse alpha. Fixed seed, so it never changes. */}
        <filter id="mp-dunes" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.045 0.07" numOctaves="3" seed="7" />
          <feColorMatrix values="0 0 0 0 0.29  0 0 0 0 0.10  0 0 0 0 0.03  1.5 0 0 0 -0.62" />
        </filter>
        <filter id="mp-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id="mp-rim-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.8" />
        </filter>
      </defs>
      <circle cx={CX} cy={CY} r={R} fill="url(#mp-body)" />
      <g clipPath="url(#mp-sphere-clip)">
        <rect x={CX - R} y={CY - R} width={R * 2} height={R * 2} filter="url(#mp-dunes)" opacity="0.38" />
        <g filter="url(#mp-soft)" opacity="0.5">
          <ellipse cx="104" cy="88" rx="8" ry="5.5" fill="url(#mp-crater)" />
          <ellipse cx="136" cy="118" rx="11" ry="7" fill="url(#mp-crater)" />
          <ellipse cx="126" cy="76" rx="5" ry="3.4" fill="url(#mp-crater)" />
          <ellipse cx="96" cy="114" rx="6" ry="4" fill="url(#mp-crater)" />
        </g>
      </g>
      {/* Atmospheric rim: brightest on the lit edge, fading toward the terminator. */}
      <circle cx={CX} cy={CY} r={R - 0.5} fill="none" stroke="url(#mp-rim)" strokeWidth="2.6" filter="url(#mp-rim-blur)" />
      <circle cx={CX} cy={CY} r={R} fill="none" stroke="url(#mp-rim)" strokeWidth="0.6" />
    </svg>
  );
}

export function MarsPlanet() {
  return (
    <div className="mars-planet" aria-hidden="true">
      <span className="mp-shadow" />
      <div className="mp-bob">
        <span className="mp-halo" />
        <RingLayer half="back" />
        <Sphere />
        <RingLayer half="front" />
      </div>
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          className={`mp-particle${p.cream ? ' cream' : ''}`}
          style={
            {
              left: `${p.left}px`,
              top: `${p.top}px`,
              width: `${p.size}px`,
              height: `${p.size}px`,
              opacity: p.opacity,
              '--mp-o': p.opacity,
              '--mp-dx': `${p.dx}px`,
              '--mp-dy': `${p.dy}px`,
              animationDuration: `${p.duration}s`,
              animationDelay: `${p.delay}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
