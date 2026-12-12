import { createContext, useContext } from 'react';
import type { HomeSection } from './home-sections.ts';

/** The top bar's call to action while the dashboard is shown: only when a primary quiz is available (Q-54). */
export interface NavCta {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/**
 * Lets the dashboard hero (Q-54) share the top bar without new requests: the hero renders into `slot` (full width, under
 * the top bar) and hands over the quiz button it already shows. The bar is on-dark on every page (Q-55). On the one-page
 * home (Q-56) the page also reports the section in view, which the bar underlines.
 * The setters are React state setters, so they are stable.
 */
export interface HeroNav {
  readonly slot: HTMLElement | null;
  readonly setCta: (cta: NavCta | null) => void;
  /** The home section in view; null off the home page. */
  readonly setSection: (section: HomeSection | null) => void;
}

const noop = () => {};
export const HeroNavContext = createContext<HeroNav>({ slot: null, setCta: noop, setSection: noop });
export const useHeroNav = () => useContext(HeroNavContext);
