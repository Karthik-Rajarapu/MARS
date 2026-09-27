import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DomainValidationError, PARAMETERS_V1, REASON_CODES, explained, reason, renderReasonExplanation } from '../../src/index.js';
import type { ParameterSet, ReasonCode } from '../../src/index.js';

describe('Reason', () => {
  it('is machine-readable: code + params, with a deterministic static explanation', () => {
    const r = reason('SCH_LADDER_STEP', { stage: 2, intervalDays: 4 });
    assert.equal(r.code, 'SCH_LADDER_STEP');
    assert.deepEqual(r.params, { stage: 2, intervalDays: 4 });
    assert.equal(r.explanation, 'Step 2 of the revision ladder: next review in 4 days.');
    assert.deepEqual(reason('SCH_LADDER_STEP', { stage: 2, intervalDays: 4 }), r);
  });

  it('leaves unknown placeholders visible rather than inventing text', () => {
    assert.match(reason('SCH_LADDER_STEP', { stage: 2 }).explanation, /\{intervalDays\}/);
  });

  it('formats raw numeric params for presentation only: {x|percent} and {x|days}', () => {
    const r = reason('RET_STRENGTHENED', { accuracy: 0.9, previousHalfLifeDays: 3.1062837, halfLifeDays: 6.2125674 });
    assert.equal(r.explanation, 'Strong recall (90%): memory now lasts longer (half-life 3.1 → 6.2 days).');
    // params stay raw machine values; formatting never changes them
    assert.equal(r.params['accuracy'], 0.9);
  });

  it('leaves a placeholder visible when its format does not apply', () => {
    assert.match(reason('RET_WEAKENED', { accuracy: 'n/a' }).explanation, /\{accuracy\|percent\}/);
  });

  it('rejects non-finite numeric parameters', () => {
    assert.throws(
      () => reason('SCH_LADDER_STEP', { stage: Number.NaN, intervalDays: 4 }),
      (error: unknown) => error instanceof DomainValidationError && error.code === 'INVALID_REASON',
    );
  });

  it('is immutable', () => {
    const r = reason('RET_HELD', {});
    assert.ok(Object.isFrozen(r));
    assert.ok(Object.isFrozen(r.params));
  });

  it('has a static English template for every code, and every code is upper snake case', () => {
    assert.ok(REASON_CODES.length > 0);
    for (const code of REASON_CODES) {
      assert.match(code, /^[A-Z]+(_[A-Z0-9]+)+$/);
      assert.ok(renderReasonExplanation(code, {}).length > 0, code);
    }
    assert.equal(new Set(REASON_CODES).size, REASON_CODES.length);
    assert.ok(Object.isFrozen(REASON_CODES));
  });

  it('rejects unknown codes at compile time', () => {
    // @ts-expect-error not a defined reason code
    const unknown: ReasonCode = 'MADE_UP_CODE';
    assert.ok(unknown);
  });
});

describe('Explained<T>', () => {
  it('preserves the parameter and model version of the ParameterSet used', () => {
    const e = explained(42, [reason('RET_HELD', {})], PARAMETERS_V1);
    assert.equal(e.value, 42);
    assert.equal(e.parameterVersion, 'params-v1');
    assert.equal(e.modelVersion, 'model-v1');
    assert.equal(e.reasons[0]?.code, 'RET_HELD');
  });

  it('traces a different ParameterSet version faithfully', () => {
    const v2: ParameterSet = { ...PARAMETERS_V1, parameterVersion: 'params-v2', modelVersion: 'model-v2' };
    const e = explained('x', [], v2);
    assert.deepEqual([e.parameterVersion, e.modelVersion], ['params-v2', 'model-v2']);
  });

  it('is immutable and does not alias the caller reason array', () => {
    const reasons = [reason('RET_HELD', {})];
    const e = explained(1, reasons, PARAMETERS_V1);
    reasons.push(reason('RET_WEAKENED', {}));
    assert.equal(e.reasons.length, 1);
    assert.ok(Object.isFrozen(e));
    assert.ok(Object.isFrozen(e.reasons));
  });
});
