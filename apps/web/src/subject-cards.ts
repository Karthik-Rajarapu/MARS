/**
 * The dashboard's subject cards (audit Q-54, carousel amendment). Pure, tested with node:test.
 * A subject is a chapter (Q-47). Every value comes from GET /journey/progress, as in the Progress section: readiness and
 * the components through chapterDisplay/componentBars, unit statuses as the server sends them. Nothing is computed
 * beyond counting statuses, and a subject that is not assessed never shows a number (RDY-03, D-04 §3.5, DESIGN §4).
 */
import type { ProgressChapter } from '@mars/contracts';
import { componentBars } from './progress.ts';
import { chapterDisplay, NOT_YET_ASSESSED } from './readiness.ts';

/** The components on an assessed card, in this order: always numbers when the chapter is assessed (RDY-03). */
const CARD_COMPONENTS = ['Retention', 'Mastery', 'Quiz accuracy'] as const;

export interface SubjectCardBar {
  readonly label: string;
  /** As displayed, e.g. "62%". */
  readonly value: string;
  /** The bar's fill in [0, 1]. */
  readonly fraction: number;
}

interface CardBase {
  readonly chapterId: string;
  /** Syllabus position, two digits ("05"): not a rank, so it survives the assessed-first order. */
  readonly number: string;
  readonly title: string;
  readonly footer: string;
  /** The button's accessible name: everything the card shows, in words. */
  readonly accessibleName: string;
}

export type SubjectCard =
  | (CardBase & {
      readonly assessed: true;
      readonly readiness: string;
      readonly bars: readonly SubjectCardBar[];
      /** The chapter's main weakness (a topic), or null when the server gives none. */
      readonly weakest: string | null;
    })
  | (CardBase & { readonly assessed: false; readonly status: typeof NOT_YET_ASSESSED });

export const COMING_SOON_FOOTER = 'QUESTIONS COMING SOON';
export const NOT_STARTED_FOOTER = 'NOT STARTED';

/**
 * Footer of a card that is not assessed, from unit statuses only: "QUESTIONS COMING SOON" only when every unit is coming
 * soon (Q-39), "N UNITS IN REVIEW" when some are in review, otherwise "NOT STARTED". Never a unit count of anything else.
 */
export function notAssessedFooter(chapter: Pick<ProgressChapter, 'topics'>): string {
  const units = chapter.topics.flatMap((t) => t.units);
  if (units.length > 0 && units.every((u) => u.status === 'coming_soon')) return COMING_SOON_FOOTER;
  const inReview = units.filter((u) => u.status === 'in_review').length;
  if (inReview > 0) return `${inReview} ${inReview === 1 ? 'UNIT' : 'UNITS'} IN REVIEW`;
  return NOT_STARTED_FOOTER;
}

function card(chapter: ProgressChapter, position: number): SubjectCard {
  const number = String(position + 1).padStart(2, '0');
  const base = { chapterId: chapter.chapterId, number, title: chapter.title };
  const view = chapter.readiness === null ? null : chapterDisplay(chapter.readiness);
  if (view === null || !view.assessed || chapter.readiness === null) {
    const footer = notAssessedFooter(chapter);
    return {
      ...base,
      assessed: false,
      status: NOT_YET_ASSESSED,
      footer,
      accessibleName: `${chapter.title}, subject ${position + 1}. ${NOT_YET_ASSESSED}. ${sentence(footer)}. Opens Progress.`,
    };
  }
  const bars = componentBars(chapter)
    .filter((b): b is SubjectCardBar => (CARD_COMPONENTS as readonly string[]).includes(b.label) && b.fraction !== null)
    .map(({ label, value, fraction }) => ({ label, value, fraction }));
  const weakest = chapter.readiness.mainWeakness;
  const footer = `COVERAGE ${view.coverage}`;
  const parts = [
    `${chapter.title}, subject ${position + 1}`,
    `Readiness ${view.readiness}`,
    bars.map((b) => `${b.label} ${b.value}`).join(', '),
    weakest === null ? null : `Weakest: ${weakest}`,
    `Coverage ${view.coverage}`,
    'Opens Progress',
  ].filter((p): p is string => p !== null && p !== '');
  return { ...base, assessed: true, readiness: view.readiness, bars, weakest, footer, accessibleName: `${parts.join('. ')}.` };
}

const sentence = (upper: string) => upper.charAt(0) + upper.slice(1).toLowerCase();

/** All subjects: the assessed ones first, then the rest, each group in syllabus order (the server's chapter order). */
export function subjectCards(chapters: readonly ProgressChapter[]): SubjectCard[] {
  const cards = chapters.map(card);
  return [...cards.filter((c) => c.assessed), ...cards.filter((c) => !c.assessed)];
}

export type CarouselLayout = 'ring' | 'grid';

/** prefers-reduced-motion: no rotation, a static grid instead. */
export function carouselLayout(prefersReducedMotion: boolean): CarouselLayout {
  return prefersReducedMotion ? 'grid' : 'ring';
}

/** Ring geometry: which card faces the front when the ring has turned `angleDeg` (card i sits at i × 360/count). */
export function frontIndex(angleDeg: number, count: number): number {
  if (count <= 0) return 0;
  const step = 360 / count;
  return ((Math.round(angleDeg / step) % count) + count) % count;
}

/** The signed shortest turn, in degrees within (-180, 180], from one ring angle to another. */
export function shortestTurn(fromDeg: number, toDeg: number): number {
  const d = (((toDeg - fromDeg) % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}
