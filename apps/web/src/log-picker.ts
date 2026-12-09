/**
 * The learning-unit picker on the log form (D-25, LOG-03), as pure functions.
 * Q-39: a unit the server marks not loggable is shown greyed out with "questions coming soon" and can't be selected.
 * The page only reads the server's `loggable` flag; it never decides loggability itself.
 */
import type { LogSuggestResponse, SyllabusView } from '@mars/contracts';

export const COMING_SOON = 'questions coming soon';

type SyllabusUnit = SyllabusView['chapters'][number]['topics'][number]['learningUnits'][number];

export interface PickerUnit {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly selectable: boolean;
  readonly note: typeof COMING_SOON | null;
}

/** The units of the selected topics, each once, in syllabus order. */
export function pickerUnits(syllabus: SyllabusView | null, topicIds: readonly string[]): PickerUnit[] {
  const seen = new Set<string>();
  const out: PickerUnit[] = [];
  for (const topic of syllabus?.chapters.flatMap((c) => c.topics) ?? []) {
    if (!topicIds.includes(topic.id)) continue;
    for (const u of topic.learningUnits as readonly SyllabusUnit[]) {
      if (seen.has(u.id)) continue;
      seen.add(u.id);
      out.push({ id: u.id, title: u.title, description: u.description, selectable: u.loggable, note: u.loggable ? null : COMING_SOON });
    }
  }
  return out;
}

/** Toggles a unit; a unit that can't be selected leaves the selection unchanged. */
export function toggleUnit(selected: readonly string[], unit: PickerUnit): string[] {
  if (!unit.selectable) return [...selected];
  return selected.includes(unit.id) ? selected.filter((id) => id !== unit.id) : [...selected, unit.id];
}

/** The ids to submit: selected units that are still shown and selectable. */
export function submittableUnitIds(selected: readonly string[], units: readonly PickerUnit[]): string[] {
  return selected.filter((id) => units.some((u) => u.id === id && u.selectable));
}

// ── Free-text suggestions (Q-41) ──────────────────────────────────────────────────────────────────
type Suggestion = LogSuggestResponse['suggestions'][number];

/** Toggles a suggested unit; a non-loggable one (Q-39) leaves the selection unchanged. */
export function toggleSuggestion(selected: readonly string[], s: Pick<Suggestion, 'unitId' | 'loggable'>): string[] {
  if (!s.loggable) return [...selected];
  return selected.includes(s.unitId) ? selected.filter((id) => id !== s.unitId) : [...selected, s.unitId];
}

export const GEMINI_NOTICE = 'Suggestions by Google Gemini: your text is sent to Google.';

/** D-18 disclosure: one line when Gemini produced the suggestions, nothing for the keyword matcher. */
export function suggestionNotice(source: LogSuggestResponse['source'] | null): string | null {
  return source === 'gemini' ? GEMINI_NOTICE : null;
}

/**
 * What the existing log command needs from the chosen suggestions: only loggable units that are still listed, and the
 * union of their topics (the command requires each unit's topic). Order follows the suggestion list.
 */
export function suggestionSubmission(suggestions: readonly Suggestion[], selected: readonly string[]): { topicIds: string[]; learningUnitIds: string[] } {
  const chosen = suggestions.filter((s) => s.loggable && selected.includes(s.unitId));
  return { topicIds: [...new Set(chosen.flatMap((s) => s.topicIds))], learningUnitIds: chosen.map((s) => s.unitId) };
}
