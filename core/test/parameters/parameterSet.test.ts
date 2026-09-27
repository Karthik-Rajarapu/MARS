import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { DomainValidationError, PARAMETERS_V1, assertValidParameterSet, validateParameterSet } from '../../src/index.js';
import type { ParameterSet } from '../../src/index.js';
import { PROPERTY_RUN } from '../support/property.js';

type Mutable<T> = { -readonly [K in keyof T]: T[K] extends object ? Mutable<T[K]> : T[K] };

/** Deep-copies V1 and applies a mutation to the copy. */
function variant(mutate: (p: Mutable<ParameterSet>) => void): ParameterSet {
  const copy = JSON.parse(JSON.stringify(PARAMETERS_V1)) as Mutable<ParameterSet>;
  mutate(copy);
  return copy;
}

function issuePaths(p: ParameterSet): string[] {
  return validateParameterSet(p).map((issue) => issue.path);
}

describe('PARAMETERS_V1', () => {
  it('validates with no issues', () => {
    assert.deepEqual(validateParameterSet(PARAMETERS_V1), []);
    assert.doesNotThrow(() => assertValidParameterSet(PARAMETERS_V1));
  });

  it('carries explicit parameter and model versions', () => {
    assert.equal(PARAMETERS_V1.parameterVersion, 'params-v1');
    assert.equal(PARAMETERS_V1.modelVersion, 'model-v1');
  });

  it('holds exactly the values defined by the decision records', () => {
    assert.equal(PARAMETERS_V1.completion.qualifyingScore, 0.35); // CMP-02
    assert.equal(PARAMETERS_V1.retention.targetRecall, 0.8); // D-01 R_TARGET
    assert.equal(PARAMETERS_V1.mastery.proficiencyThreshold, 0.7); // D-03 θ
    assert.equal(PARAMETERS_V1.mastery.regressionThreshold, 0.5); // D-03 θ_REGRESS
    assert.equal(PARAMETERS_V1.scheduling.rawWeight, 0.3); // SCH-02
    assert.equal(PARAMETERS_V1.scheduling.adaptiveWeight, 0.7); // SCH-02
    assert.equal(PARAMETERS_V1.scheduling.maxIntervalDays, 60); // D-02 I_MAX
    assert.deepEqual(PARAMETERS_V1.scheduling.checkpointDays, [1, 3, 7, 21]); // SCH-01
    assert.equal(PARAMETERS_V1.scheduling.calibrationMode, true); // decision A
    assert.equal(PARAMETERS_V1.exit.minCycleDays, 21); // EXIT-01
    assert.equal(PARAMETERS_V1.debt.lockThreshold, 3); // DEBT-04
  });

  it('is deeply frozen (no mutable global state)', () => {
    const visit = (value: unknown, path: string): void => {
      if (value === null || typeof value !== 'object') return;
      assert.ok(Object.isFrozen(value), `${path} must be frozen`);
      for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`);
    };
    visit(PARAMETERS_V1, 'PARAMETERS_V1');
  });
});

describe('validateParameterSet rejects invalid sets', () => {
  const cases: ReadonlyArray<readonly [string, (p: Mutable<ParameterSet>) => void, string]> = [
    ['empty parameter version', (p) => { p.parameterVersion = ''; }, 'parameterVersion'],
    ['empty model version', (p) => { p.modelVersion = ' '; }, 'modelVersion'],
    ['qualifying score ≥ 1', (p) => { p.completion.qualifyingScore = 1; }, 'completion.qualifyingScore'],
    ['retention target outside (0,1)', (p) => { p.retention.targetRecall = 1.2; }, 'retention.targetRecall'],
    ['max growth ≤ 1', (p) => { p.retention.maxGrowth = 1; }, 'retention.maxGrowth'],
    ['min growth ≥ 1', (p) => { p.retention.minGrowth = 1; }, 'retention.minGrowth'],
    ['spacing bounds not around 1', (p) => { p.retention.minSpacingFactor = 1.2; }, 'retention.minSpacingFactor'],
    ['non-positive prior pseudo-count', (p) => { p.retention.priorPseudoCount = 0; }, 'retention.priorPseudoCount'],
    ['half-life bounds inverted', (p) => { p.retention.minHalfLifeDays = 400; }, 'retention.minHalfLifeDays'],
    ['scheduling weights not summing to 1', (p) => { p.scheduling.rawWeight = 0.4; }, 'scheduling.rawWeight'],
    ['checkpoints not strictly increasing', (p) => { p.scheduling.checkpointDays = [1, 7, 3, 21]; }, 'scheduling.checkpointDays'],
    ['non-integer checkpoint', (p) => { p.scheduling.checkpointDays = [1, 3.5, 7, 21]; }, 'scheduling.checkpointDays'],
    ['overconfident target not stricter than target', (p) => { p.scheduling.overconfidentTargetRecall = 0.8; }, 'scheduling.overconfidentTargetRecall'],
    ['interval bounds inverted', (p) => { p.scheduling.maxIntervalDays = 0; }, 'scheduling.maxIntervalDays'],
    ['regression threshold not below proficiency', (p) => { p.mastery.regressionThreshold = 0.7; }, 'mastery.regressionThreshold'],
    ['wrong number of per-level minimums', (p) => { p.mastery.minEvidenceByLevel = { 1: 2, 2: 2, 3: 3 } as never; }, 'mastery.minEvidenceByLevel'],
    ['window smaller than a minimum', (p) => { p.mastery.windowSize = 2; }, 'mastery.windowSize'],
    ['exam-equivalent weight above PYQ weight', (p) => { p.evidence.examEquivalentWeight = 1.2; }, 'evidence.examEquivalentWeight'],
    ['readiness weights not summing to 1', (p) => { p.readiness.componentWeights.accuracy = 0.2; }, 'readiness.componentWeights'],
    ['non-integer readiness window', (p) => { p.readiness.windows.pyq = 6.5; }, 'readiness.windows.pyq'],
    ['mapping minimum outside (0,1]', (p) => { p.importance.mappingMin = 0; }, 'importance.mappingMin'],
    ['debt lock threshold 0', (p) => { p.debt.lockThreshold = 0; }, 'debt.lockThreshold'],
    ['min cycle not an integer', (p) => { p.exit.minCycleDays = 20.5; }, 'exit.minCycleDays'],
  ];

  for (const [label, mutate, expectedPath] of cases) {
    it(label, () => {
      const invalid = variant(mutate);
      assert.ok(issuePaths(invalid).includes(expectedPath), `expected an issue at ${expectedPath}, got ${issuePaths(invalid).join(', ')}`);
      assert.throws(
        () => assertValidParameterSet(invalid),
        (error: unknown) => error instanceof DomainValidationError && error.code === 'INVALID_PARAMETER_SET',
      );
    });
  }

  it('property: any raw/adaptive weight pair that does not sum to 1 is rejected', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (raw, adaptive) => {
        fc.pre(Math.abs(raw + adaptive - 1) > 1e-6);
        const invalid = variant((p) => {
          p.scheduling.rawWeight = raw;
          p.scheduling.adaptiveWeight = adaptive;
        });
        assert.ok(issuePaths(invalid).includes('scheduling.rawWeight'));
      }),
      PROPERTY_RUN,
    );
  });

  it('is deterministic: validating the same set twice gives identical issues', () => {
    const invalid = variant((p) => {
      p.scheduling.rawWeight = 0.5;
      p.debt.lockThreshold = -1;
    });
    assert.deepEqual(validateParameterSet(invalid), validateParameterSet(invalid));
  });
});
