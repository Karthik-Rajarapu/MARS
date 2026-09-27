import { DomainValidationError } from '../domain/errors.js';
import type { ParameterSet } from '../parameters/parameterSet.js';
import { formatReasonParam } from './format.js';
import { REASON_TEMPLATES } from './reasonCodes.js';
import type { ReasonCode } from './reasonCodes.js';

export type ReasonParamValue = string | number | boolean;
export type ReasonParams = Readonly<Record<string, ReasonParamValue>>;

/** One machine-readable reason behind a computed value. */
export interface Reason {
  readonly code: ReasonCode;
  readonly params: ReasonParams;
  /** Deterministic English rendering of the static template. Never model-generated. */
  readonly explanation: string;
}

/** A computed value with its reasons and the exact versions that produced it. */
export interface Explained<T> {
  readonly value: T;
  readonly reasons: readonly Reason[];
  readonly parameterVersion: string;
  readonly modelVersion: string;
}

/** `{name}` or `{name|format}` (see format.ts). */
const PLACEHOLDER = /\{(\w+)(?:\|(\w+))?\}/g;

/**
 * Fills a code's template from params. A placeholder whose param is missing, or whose
 * format does not apply, is left visible. Text is never invented.
 */
export function renderReasonExplanation(code: ReasonCode, params: ReasonParams): string {
  return REASON_TEMPLATES[code].replace(PLACEHOLDER, (placeholder, name: string, format: string | undefined) => {
    const value = params[name];
    if (!Object.hasOwn(params, name) || value === undefined) return placeholder;
    return formatReasonParam(value, format) ?? placeholder;
  });
}

export function reason(code: ReasonCode, params: ReasonParams = {}): Reason {
  for (const [name, value] of Object.entries(params)) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new DomainValidationError('INVALID_REASON', `Reason ${code} has a non-finite parameter`, [name]);
    }
  }
  const frozenParams = Object.freeze({ ...params });
  return Object.freeze({ code, params: frozenParams, explanation: renderReasonExplanation(code, frozenParams) });
}

/** Wraps a value with its reasons, stamped with the ParameterSet's versions. */
export function explained<T>(
  value: T,
  reasons: readonly Reason[],
  parameters: Pick<ParameterSet, 'parameterVersion' | 'modelVersion'>,
): Explained<T> {
  return Object.freeze({
    value,
    reasons: Object.freeze([...reasons]),
    parameterVersion: parameters.parameterVersion,
    modelVersion: parameters.modelVersion,
  });
}
