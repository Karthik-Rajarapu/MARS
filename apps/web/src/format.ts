/** Display helpers. Pure functions, tested with node:test. */

/** 0.8234 → "82%". Values are shown as whole percentages; null means "not yet assessed". */
export function percent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${Math.round(value * 100)}%`;
}

/** "2026-10-14" → "Wed 14 Oct" (rendered in UTC so the local date never shifts). */
export function shortDate(localDate: string | null): string {
  if (localDate === null) return '—';
  const date = new Date(`${localDate}T00:00:00Z`);
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Seconds → "about 6 min". */
export function minutes(seconds: number): string {
  return `about ${Math.max(1, Math.round(seconds / 60))} min`;
}

/**
 * QS-02: only official PYQs carry a server label starting "Official PYQ"; every other source says "(not a PYQ)",
 * so a plain "contains PYQ" check would be wrong. Used only to style the source tag.
 */
export function isOfficialPyqLabel(sourceLabel: string): boolean {
  return sourceLabel.startsWith('Official PYQ');
}

export const MASTERY_NAMES = ['Not yet demonstrated', 'L1 Conceptual', 'L2 Problem-based', 'L3 PYQ', 'L4 Exam-level PYQ'] as const;

export function masteryName(level: number): string {
  return MASTERY_NAMES[level] ?? `L${level}`;
}

/** The browser's IANA timezone, used at registration (D-27 §2). */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
