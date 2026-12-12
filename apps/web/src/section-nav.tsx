import { useCallback, type MouseEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { scrollBehaviorFor, sectionHref, type HomeSection } from './home-sections.ts';

const prefersReducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Scrolls a home section to just under the top bar (each section's scroll-margin-top). Smooth unless reduced motion. */
export function scrollToSection(section: HomeSection): void {
  const behavior = scrollBehaviorFor(prefersReducedMotion());
  if (section === 'top') {
    window.scrollTo({ top: 0, behavior });
    return;
  }
  document.getElementById(section)?.scrollIntoView({ behavior, block: 'start' });
}

/**
 * Goes to a home section (audit Q-56). On the home page it scrolls there and replaces the URL's hash, so a click adds
 * no history entry. Elsewhere (Quiz, Result) it navigates to "/#section"; the home page scrolls there once loaded.
 */
export function useGoToSection(): (section: HomeSection) => void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return useCallback(
    (section: HomeSection) => {
      if (pathname === '/') {
        scrollToSection(section);
        navigate({ hash: section }, { replace: true });
      } else {
        navigate(sectionHref(section));
      }
    },
    [navigate, pathname],
  );
}

/**
 * A link to a home section: a real "/#section" href (so it can be opened in a new tab), handled in-page on a plain click.
 */
export function SectionLink({
  section,
  className,
  children,
  ariaLabel,
  ariaCurrent,
}: {
  section: HomeSection;
  className?: string | undefined;
  children: ReactNode;
  ariaLabel?: string | undefined;
  ariaCurrent?: boolean | undefined;
}) {
  const go = useGoToSection();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(section);
  };
  return (
    <a href={sectionHref(section)} className={className} onClick={onClick} aria-label={ariaLabel} aria-current={ariaCurrent ? 'location' : undefined}>
      {children}
    </a>
  );
}
