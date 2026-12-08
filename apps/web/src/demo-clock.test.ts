/** The "Next day" button's show/hide rule (A-01): only when the server enables the demo clock. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowDemoClock } from './demo-clock.ts';

describe('demo clock button visibility (A-01)', () => {
  it('is absent when the flag is false or the config is not loaded', () => {
    assert.equal(shouldShowDemoClock({ demoClock: false, environment: 'development' }), false);
    assert.equal(shouldShowDemoClock(null), false);
  });

  it('is shown when the server enables the demo clock', () => {
    assert.equal(shouldShowDemoClock({ demoClock: true, environment: 'development' }), true);
  });

  it('is absent in production even if the flag were true', () => {
    assert.equal(shouldShowDemoClock({ demoClock: true, environment: 'production' }), false);
  });
});
