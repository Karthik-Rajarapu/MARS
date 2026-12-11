import { createContext, useContext } from 'react';

/** The top bar's call to action while the dashboard is shown: only when a primary quiz is available (Q-54). */
export interface NavCta {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/**
 * Lets the dashboard hero (Q-54) style the top bar without new requests: the hero renders into `slot` (full width, under
 * the top bar), says whether the bar is over its dark area, and hands over the quiz button it already shows.
 * The setters are React state setters, so they are stable.
 */
export interface HeroNav {
  readonly slot: HTMLElement | null;
  readonly setOnDark: (onDark: boolean) => void;
  readonly setCta: (cta: NavCta | null) => void;
}

const noop = () => {};
export const HeroNavContext = createContext<HeroNav>({ slot: null, setOnDark: noop, setCta: noop });
export const useHeroNav = () => useContext(HeroNavContext);
