// Pure, deterministic validation of a ParameterSet. It returns every problem found;
// it never mutates or repairs the input.

import { DomainValidationError } from '../domain/errors.js';
import { isNonEmptyTrimmed } from '../internal/checks.js';
import type { ParameterSet } from './parameterSet.js';

export interface ParameterIssue {
  /** Dotted path of the offending parameter, e.g. `scheduling.rawWeight`. */
  readonly path: string;
  readonly message: string;
}

/** Floating-point tolerance when checking that weights sum to 1. */
const WEIGHT_SUM_TOLERANCE = 1e-9;

const isFiniteNumber = (x: number) => typeof x === 'number' && Number.isFinite(x);
const inOpenUnit = (x: number) => isFiniteNumber(x) && x > 0 && x < 1;
const inHalfOpenUnit = (x: number) => isFiniteNumber(x) && x > 0 && x <= 1;
const inClosedUnit = (x: number) => isFiniteNumber(x) && x >= 0 && x <= 1;
const isPositive = (x: number) => isFiniteNumber(x) && x > 0;
const isPositiveInteger = (x: number) => Number.isInteger(x) && x > 0;
const sumsToOne = (values: readonly number[]) =>
  values.every(inClosedUnit) && Math.abs(values.reduce((a, b) => a + b, 0) - 1) <= WEIGHT_SUM_TOLERANCE;

export function validateParameterSet(p: ParameterSet): readonly ParameterIssue[] {
  const issues: ParameterIssue[] = [];
  const check = (ok: boolean, path: string, message: string) => {
    if (!ok) issues.push(Object.freeze({ path, message }));
  };

  check(isNonEmptyTrimmed(p.parameterVersion), 'parameterVersion', 'must be a non-empty trimmed string');
  check(isNonEmptyTrimmed(p.modelVersion), 'modelVersion', 'must be a non-empty trimmed string');

  check(inOpenUnit(p.completion.qualifyingScore), 'completion.qualifyingScore', 'must be in (0, 1)');

  check(inOpenUnit(p.evidence.baselineWeight), 'evidence.baselineWeight', 'must be in (0, 1)');
  check(inOpenUnit(p.evidence.examEquivalentWeight), 'evidence.examEquivalentWeight', 'must be in (0, 1): strictly below an official PYQ');

  const r = p.retention;
  check(inOpenUnit(r.targetRecall), 'retention.targetRecall', 'must be in (0, 1)');
  check(isFiniteNumber(r.maxGrowth) && r.maxGrowth > 1, 'retention.maxGrowth', 'must be > 1');
  check(inOpenUnit(r.minGrowth), 'retention.minGrowth', 'must be in (0, 1)');
  check(inHalfOpenUnit(r.minSpacingFactor), 'retention.minSpacingFactor', 'must be in (0, 1]');
  check(isFiniteNumber(r.maxSpacingFactor) && r.maxSpacingFactor >= 1, 'retention.maxSpacingFactor', 'must be ≥ 1');
  check(isPositive(r.priorPseudoCount), 'retention.priorPseudoCount', 'must be > 0');
  check(isFiniteNumber(r.wrongHardDiscount) && r.wrongHardDiscount >= 0 && r.wrongHardDiscount < 1, 'retention.wrongHardDiscount', 'must be in [0, 1)');
  check(isPositive(r.minHalfLifeDays) && r.minHalfLifeDays < r.maxHalfLifeDays, 'retention.minHalfLifeDays', 'must be > 0 and below maxHalfLifeDays');
  check(isFiniteNumber(r.maxHalfLifeDays), 'retention.maxHalfLifeDays', 'must be finite');
  check(inClosedUnit(r.defaultDifficulty), 'retention.defaultDifficulty', 'must be in [0, 1]');

  const s = p.scheduling;
  check(sumsToOne([s.rawWeight, s.adaptiveWeight]), 'scheduling.rawWeight', 'rawWeight and adaptiveWeight must be in [0, 1] and sum to 1');
  check(
    s.checkpointDays.length > 0 &&
      s.checkpointDays.every(isPositiveInteger) &&
      s.checkpointDays.every((day, i) => i === 0 || day > (s.checkpointDays[i - 1] ?? day)),
    'scheduling.checkpointDays',
    'must be non-empty, positive integers, strictly increasing',
  );
  check(
    isFiniteNumber(s.overconfidentTargetRecall) && s.overconfidentTargetRecall > r.targetRecall && s.overconfidentTargetRecall < 1,
    'scheduling.overconfidentTargetRecall',
    'must be stricter than retention.targetRecall and below 1',
  );
  check(inHalfOpenUnit(s.confidenceGap), 'scheduling.confidenceGap', 'must be in (0, 1]');
  check(isPositiveInteger(s.minIntervalDays), 'scheduling.minIntervalDays', 'must be a positive integer');
  check(isPositiveInteger(s.maxIntervalDays) && s.maxIntervalDays >= s.minIntervalDays, 'scheduling.maxIntervalDays', 'must be an integer ≥ minIntervalDays');
  check(
    Number.isInteger(s.recoveryIntervalDays) && s.recoveryIntervalDays >= s.minIntervalDays && s.recoveryIntervalDays <= s.maxIntervalDays,
    'scheduling.recoveryIntervalDays',
    'must be an integer within [minIntervalDays, maxIntervalDays]',
  );
  check(typeof s.calibrationMode === 'boolean', 'scheduling.calibrationMode', 'must be a boolean');

  const m = p.mastery;
  const minimums = [m.minEvidenceByLevel[1], m.minEvidenceByLevel[2], m.minEvidenceByLevel[3], m.minEvidenceByLevel[4]];
  check(inOpenUnit(m.proficiencyThreshold), 'mastery.proficiencyThreshold', 'must be in (0, 1)');
  check(
    inOpenUnit(m.regressionThreshold) && m.regressionThreshold < m.proficiencyThreshold,
    'mastery.regressionThreshold',
    'must be in (0, proficiencyThreshold) to give hysteresis',
  );
  check(
    Object.keys(m.minEvidenceByLevel).length === minimums.length && minimums.every((x) => x !== undefined && isPositive(x)),
    'mastery.minEvidenceByLevel',
    'must define a positive minimum for exactly levels 1–4',
  );
  check(
    isPositiveInteger(m.windowSize) && minimums.every((x) => x === undefined || m.windowSize >= x),
    'mastery.windowSize',
    'must be a positive integer that can hold every per-level minimum',
  );
  check(isPositiveInteger(m.examLevelDistinctDays), 'mastery.examLevelDistinctDays', 'must be a positive integer');
  check(isPositive(m.smoothingPriorCorrect), 'mastery.smoothingPriorCorrect', 'must be > 0');
  check(isPositive(m.smoothingPriorIncorrect), 'mastery.smoothingPriorIncorrect', 'must be > 0');

  check(isPositiveInteger(p.exit.minCycleDays), 'exit.minCycleDays', 'must be a positive integer');

  const w = p.readiness.componentWeights;
  check(sumsToOne([w.retention, w.mastery, w.pyq, w.examLevel, w.accuracy]), 'readiness.componentWeights', 'must be in [0, 1] and sum to 1');
  check(isPositive(p.readiness.fullCreditEvidence), 'readiness.fullCreditEvidence', 'must be > 0');
  check(isPositiveInteger(p.readiness.windows.accuracy), 'readiness.windows.accuracy', 'must be a positive integer');
  check(isPositiveInteger(p.readiness.windows.pyq), 'readiness.windows.pyq', 'must be a positive integer');
  check(isPositiveInteger(p.readiness.windows.examLevel), 'readiness.windows.examLevel', 'must be a positive integer');

  const i = p.importance;
  check(sumsToOne([i.signalWeights.official, i.signalWeights.pyq]), 'importance.signalWeights', 'must be in [0, 1] and sum to 1');
  check(isPositiveInteger(i.pyqMinYears), 'importance.pyqMinYears', 'must be a positive integer');
  check(isPositiveInteger(i.pyqYearsWindow) && i.pyqYearsWindow >= i.pyqMinYears, 'importance.pyqYearsWindow', 'must be an integer ≥ pyqMinYears');
  check(inHalfOpenUnit(i.mappingMin), 'importance.mappingMin', 'must be in (0, 1]');
  check(inHalfOpenUnit(i.floorShareOfUniform), 'importance.floorShareOfUniform', 'must be in (0, 1]');
  check(isPositiveInteger(i.topicMinPyqQuestions), 'importance.topicMinPyqQuestions', 'must be a positive integer');

  check(isPositiveInteger(p.debt.lockThreshold), 'debt.lockThreshold', 'must be a positive integer');

  return Object.freeze(issues);
}

/** Throws `INVALID_PARAMETER_SET` listing every issue, or returns normally. */
export function assertValidParameterSet(p: ParameterSet): void {
  const issues = validateParameterSet(p);
  if (issues.length > 0) {
    throw new DomainValidationError(
      'INVALID_PARAMETER_SET',
      `Invalid ParameterSet ${p.parameterVersion}`,
      issues.map((issue) => `${issue.path}: ${issue.message}`),
    );
  }
}
