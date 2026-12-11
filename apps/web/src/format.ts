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

/** Used when the browser cannot report a usable IANA zone. The first release targets GATE CSE students in India. */
export const FALLBACK_TIME_ZONE = 'Asia/Kolkata';

/**
 * The browser's IANA timezone, captured automatically at registration (D-27 §2). Falls back to FALLBACK_TIME_ZONE when
 * detection fails or yields a zone the platform cannot use, so the value passes the server's IANA check (POST /me).
 * `detect` is injectable for tests.
 */
export function browserTimeZone(detect: () => string | undefined = () => Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  try {
    const zone = detect();
    if (typeof zone !== 'string' || zone.length === 0 || zone.length > 64) return FALLBACK_TIME_ZONE;
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

/** Whole days from one local date ("YYYY-MM-DD") to another; negative when `to` is earlier. */
export function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * The exam date in the dashboard header (Q-53): like shortDate, plus the year when it is not `today`'s year
 * ("Wed 12 Dec 2029"). `today` is the server's local date, so it follows the demo clock.
 */
export function examDate(localDate: string, today: string): string {
  const year = localDate.slice(0, 4);
  return year === today.slice(0, 4) ? shortDate(localDate) : `${shortDate(localDate)} ${year}`;
}

/** The browser's local date as "YYYY-MM-DD". */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * The attempt date input's bounds (Q-53): tomorrow to the same calendar date 3 years on (29 Feb → 28 Feb).
 * Mirrors the server's check, which stays the authority.
 */
export function attemptDateBounds(today: string): { min: string; max: string } {
  const t = new Date(`${today}T00:00:00Z`);
  const tomorrow = new Date(t.getTime() + 86_400_000).toISOString().slice(0, 10);
  const year = t.getUTCFullYear() + 3;
  const month = t.getUTCMonth() + 1;
  let day = t.getUTCDate();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (month === 2 && day === 29 && !leap) day = 28;
  return { min: tomorrow, max: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` };
}
