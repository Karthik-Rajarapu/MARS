/**
 * The one-page home (audit Q-56): the dashboard, Log learning and Progress are sections of "/", reached by in-page
 * anchors. Pure, so the section order, numbering and redirects are tested with node:test.
 */

/** The home page's sections, in page order. */
export const HOME_SECTIONS = ['top', 'readiness', 'dashboard', 'log', 'progress'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

/** The top bar's links, in order. The logo goes to #top. */
export type NavSection = 'dashboard' | 'log' | 'progress';
export const NAV_LINKS: readonly { readonly section: NavSection; readonly label: string }[] = [
  { section: 'dashboard', label: 'Dashboard' },
  { section: 'log', label: 'Log learning' },
  { section: 'progress', label: 'Progress' },
];

/** The nav link underlined while a section is in view: the hero and readiness belong to Dashboard. */
export function navSectionFor(section: HomeSection): NavSection {
  return section === 'log' || section === 'progress' ? section : 'dashboard';
}

/**
 * The section in view: of the sections crossing the band just under the top bar, the first in page order. A section
 * stays active until its bottom passes under the bar, so the underline moves when the next section reaches the bar.
 */
export function activeSectionOf(inBand: ReadonlySet<HomeSection>): HomeSection | null {
  return HOME_SECTIONS.find((s) => inBand.has(s)) ?? null;
}

/** "#log" → "log". Anything that is not a home section is null, so a stray hash never scrolls. */
export function sectionFromHash(hash: string): HomeSection | null {
  const id = hash.startsWith('#') ? hash.slice(1) : hash;
  return (HOME_SECTIONS as readonly string[]).includes(id) ? (id as HomeSection) : null;
}

/** The in-app URL of a section: "/#log". */
export const sectionHref = (section: HomeSection): string => `/#${section}`;

/** The old pages are sections now: /log and /progress redirect to their anchors on the home page. */
export const LEGACY_SECTION_ROUTES: Readonly<Record<string, string>> = { '/log': sectionHref('log'), '/progress': sectionHref('progress') };

export function legacySectionRedirect(pathname: string): string | null {
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return LEGACY_SECTION_ROUTES[path] ?? null;
}

/**
 * Section tags run in page order. The hero's tag is unnumbered; Exam Readiness is 02, then At a glance 03, Revision
 * schedule 04, Readiness by chapter 05 and Retention 06. Backlog (07) shows only with unfinished required quizzes, so
 * Log learning and Progress follow whatever came before them, with no gap.
 */
export interface SectionNumbers {
  readonly backlog: string | null;
  readonly log: string;
  readonly progress: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

export function sectionNumbers(hasBacklog: boolean): SectionNumbers {
  const afterRetention = 7;
  const log = hasBacklog ? afterRetention + 1 : afterRetention;
  return { backlog: hasBacklog ? pad(afterRetention) : null, log: pad(log), progress: pad(log + 1) };
}

/** Smooth scrolling, except under prefers-reduced-motion. */
export function scrollBehaviorFor(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? 'auto' : 'smooth';
}
