/**
 * Q-41: keyword suggestions for the log form. The student types what they studied and MARS proposes catalog units;
 * the student picks. Pure and deterministic: text, units and keywords in, ranked suggestions out. No clock, I/O or AI.
 * Suggestions decide nothing (LOG-04): logging still goes through the existing log command.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Catalog } from './catalog.ts';

export const MAX_SUGGESTIONS = 5;

export interface SuggestUnit {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly chapterTitle: string;
  readonly topicIds: readonly string[];
  readonly topicTitles: readonly string[];
  readonly loggable: boolean;
}

/** `units` maps a unit id to its keywords (the Q-41 keyword file). */
export interface KeywordFile {
  readonly syllabusVersionId: string;
  readonly units: Readonly<Record<string, readonly string[]>>;
}

export interface Suggestion {
  readonly unitId: string;
  readonly title: string;
  readonly chapterTitle: string;
  readonly topicIds: string[];
  readonly topicTitles: string[];
  readonly loggable: boolean;
  readonly matched: string[];
}

/** A pure, synchronous matcher: the keyword matcher below. */
export interface UnitSuggester {
  suggest(text: string, units: readonly SuggestUnit[], keywords: KeywordFile | null): Suggestion[];
}

/** Which suggester produced a list; the web shows a privacy notice only for "gemini" (D-18). */
export type SuggestSource = 'gemini' | 'keywords';
export interface SuggestResult {
  readonly source: SuggestSource;
  readonly suggestions: Suggestion[];
}

/** What the log-suggest route calls: the keyword matcher, or Gemini wrapping it as fallback (gemini-suggest.ts). */
export interface LogSuggester {
  suggest(text: string, units: readonly SuggestUnit[], keywords: KeywordFile | null): Promise<SuggestResult>;
}

/** The keyword matcher as a LogSuggester (SUGGEST_LLM=off, and Gemini's fallback). */
export function keywordLogSuggester(matcher: UnitSuggester = new KeywordSuggester()): LogSuggester {
  return { suggest: async (text, units, keywords) => ({ source: 'keywords', suggestions: matcher.suggest(text, units, keywords) }) };
}

/** Lowercase, apostrophes dropped ("kruskal's" is "kruskals"), other punctuation to spaces, whitespace collapsed. */
export function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Plural tolerance, applied to keyword and text tokens alike so both reach the same stem: "ies" becomes "y", "es" is
 * dropped after s, x, z, ch or sh, any other trailing "s" is dropped. Short tokens (under 4 letters: "dfs", "ips")
 * and endings "ss", "us", "is" ("class", "status", "analysis") are left alone.
 */
export function stemToken(t: string): string {
  if (t.length < 4 || !t.endsWith('s') || /(ss|us|is)$/.test(t)) return t;
  if (t.endsWith('ies')) return `${t.slice(0, -3)}y`;
  if (/(s|x|z|ch|sh)es$/.test(t)) return t.slice(0, -2);
  return t.slice(0, -1);
}

const stemmed = (normalised: string): string => normalised.split(' ').map(stemToken).join(' ');

const STOPWORDS = new Set(['and', 'the', 'for', 'with', 'from', 'that', 'this', 'are', 'its', 'into', 'using', 'use', 'one', 'how', 'what', 'their', 'of', 'in', 'on', 'to', 'a', 'an', 'is', 'as', 'by', 'or']);

/** No keyword file (the dev fixture): terms come from the unit's title (whole phrase and content words) and description words. */
function fallbackTerms(unit: SuggestUnit): string[] {
  const title = normalise(unit.title);
  const words = normalise(`${unit.title} ${unit.description}`)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return [...new Set([title, ...words])].filter((t) => t !== '');
}

function termsFor(unit: SuggestUnit, keywords: KeywordFile | null): string[] {
  if (keywords === null) return fallbackTerms(unit);
  return [...new Set((keywords.units[unit.id] ?? []).map(normalise).filter((k) => k !== ''))];
}

export class KeywordSuggester implements UnitSuggester {
  suggest(text: string, units: readonly SuggestUnit[], keywords: KeywordFile | null): Suggestion[] {
    const haystack = ` ${stemmed(normalise(text))} `;
    if (haystack.trim() === '') return [];
    const scored: Array<{ unit: SuggestUnit; score: number; matched: string[] }> = [];
    for (const unit of units) {
      let score = 0;
      const matched: string[] = [];
      for (const term of termsFor(unit, keywords)) {
        // Padding with spaces makes this a word-boundary match; multi-word terms match as phrases.
        if (!haystack.includes(` ${stemmed(term)} `)) continue;
        matched.push(term);
        score += term.split(' ').length; // a phrase is stronger evidence than a single word
      }
      if (score > 0) scored.push({ unit, score, matched });
    }
    scored.sort((a, b) => b.score - a.score || (a.unit.id < b.unit.id ? -1 : a.unit.id > b.unit.id ? 1 : 0));
    return scored.slice(0, MAX_SUGGESTIONS).map(({ unit, matched }) => toSuggestion(unit, matched));
  }
}

/** A catalog unit as a suggestion; `matched` lists keyword terms (empty for Gemini). */
export function toSuggestion(unit: SuggestUnit, matched: string[]): Suggestion {
  return {
    unitId: unit.id,
    title: unit.title,
    chapterTitle: unit.chapterTitle,
    topicIds: [...unit.topicIds],
    topicTitles: [...unit.topicTitles],
    loggable: unit.loggable,
    matched,
  };
}

/** The catalog's units with their chapter and topic titles resolved, in catalog order. */
export function suggestUnits(catalog: Catalog): SuggestUnit[] {
  const topicInfo = new Map<string, { title: string; chapterTitle: string }>();
  for (const c of catalog.chapters) for (const t of c.topics) topicInfo.set(t.id, { title: t.title, chapterTitle: c.title });
  return [...catalog.units.values()].map((u) => ({
    id: u.id,
    title: u.title,
    description: u.description,
    chapterTitle: topicInfo.get(u.topicIds[0] ?? '')?.chapterTitle ?? '',
    topicIds: u.topicIds,
    topicTitles: u.topicIds.map((id) => topicInfo.get(id)?.title ?? id),
    loggable: u.loggable,
  }));
}

const keywordCache = new Map<string, KeywordFile | null>();

/** The keyword file for a syllabus version, or null when the version has none (the dev fixture). Cached. */
export async function loadKeywords(syllabusVersionId: string): Promise<KeywordFile | null> {
  if (!/^[A-Za-z0-9._-]+$/.test(syllabusVersionId)) return null;
  if (keywordCache.has(syllabusVersionId)) return keywordCache.get(syllabusVersionId) ?? null;
  let file: KeywordFile | null = null;
  try {
    const raw = JSON.parse(await readFile(fileURLToPath(new URL(`../../reference/gate-cse/${syllabusVersionId}.keywords.json`, import.meta.url)), 'utf8')) as Partial<KeywordFile>;
    if (raw.syllabusVersionId === syllabusVersionId && typeof raw.units === 'object' && raw.units !== null) file = raw as KeywordFile;
  } catch {
    file = null; // missing or unreadable: fall back to titles and descriptions
  }
  keywordCache.set(syllabusVersionId, file);
  return file;
}
