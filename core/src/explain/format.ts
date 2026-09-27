// Presentation-only formatting of reason parameters inside `{name|format}` placeholders.
// Params always stay raw machine values; formatting never feeds back into any model.

import type { ReasonParamValue } from './reason.js';

const PERCENT_SCALE = 100;
const DAYS_DECIMALS = 1;

const FORMATTERS: Readonly<Record<string, (value: number) => string>> = Object.freeze({
  percent: (value: number) => String(Math.round(value * PERCENT_SCALE)),
  days: (value: number) => value.toFixed(DAYS_DECIMALS),
});

/** Renders a param with an optional format. Returns null when the format does not apply. */
export function formatReasonParam(value: ReasonParamValue, format: string | undefined): string | null {
  if (format === undefined) return String(value);
  const formatter = FORMATTERS[format];
  return formatter !== undefined && typeof value === 'number' ? formatter(value) : null;
}
