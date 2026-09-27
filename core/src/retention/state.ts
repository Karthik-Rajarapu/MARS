// D-01 retention state and its non-evidence transitions.

import type { LearningUnitId } from '../domain/ids.js';
import type { LocalDate } from '../domain/localDate.js';
import { explained, reason } from '../explain/reason.js';
import type { Explained } from '../explain/reason.js';
import { assertSameVersions, versionStamp } from '../internal/versions.js';
import type { ParameterSet } from '../parameters/parameterSet.js';

/** Per student × learning unit (DOMAIN_MODEL RetentionState). Derived only from evidence. */
export interface RetentionState {
  readonly learningUnitId: LearningUnitId;
  /** H: half-life in days. */
  readonly halfLifeDays: number;
  /** D: demonstrated retention in [0, 1], the displayed score. null = not yet assessed. */
  readonly demonstratedRetention: number | null;
  /** W_cum: cumulative evidence weight. */
  readonly cumulativeEvidenceWeight: number;
  /** C_cum: cumulative correct-weighted evidence (D-04 evidence sufficiency). */
  readonly cumulativeCorrectWeight: number;
  /** t_last: date of the last evidence, or the Day-0 log date. */
  readonly lastEvidenceDate: LocalDate;
  /** True once the LU has exited. Only manual-revision evidence then updates it (EXIT-02, EXIT-03). */
  readonly frozen: boolean;
  readonly parameterVersion: string;
  readonly modelVersion: string;
}

/** H0 = 1 / log2(1 / R_TARGET): derived so that R(Day 1) = R_TARGET (D-01 §3). */
export function initialHalfLifeDays(parameters: ParameterSet): number {
  return 1 / Math.log2(1 / parameters.retention.targetRecall);
}

/** State when learning is logged (Day 0). D is undefined until the first evidence. */
export function initialRetentionState(
  learningUnitId: LearningUnitId,
  logDate: LocalDate,
  parameters: ParameterSet,
): RetentionState {
  return Object.freeze({
    learningUnitId,
    halfLifeDays: initialHalfLifeDays(parameters),
    demonstratedRetention: null,
    cumulativeEvidenceWeight: 0,
    cumulativeCorrectWeight: 0,
    lastEvidenceDate: logDate,
    frozen: false,
    ...versionStamp(parameters),
  });
}

/**
 * The displayed retention score D. Evidence-derived and time-independent (C-01):
 * it deliberately takes no date. null means "not yet assessed", never 0%.
 */
export function demonstratedRetention(state: RetentionState): number | null {
  return state.demonstratedRetention;
}

/** Freezes retention when the LU exits (EXIT-02). The exit decision itself belongs to D-03. */
export function freezeRetentionAtExit(state: RetentionState, parameters: ParameterSet): Explained<RetentionState> {
  assertSameVersions(state, parameters);
  return explained(Object.freeze({ ...state, frozen: true }), [reason('RET_FROZEN_EXITED')], parameters);
}
