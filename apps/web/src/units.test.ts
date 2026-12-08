/** The dashboard's unit list (DASH-01, EXIT-02): exited units are left out, with the right empty text. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_LOCKED_IN, NOTHING_LOGGED, unitsEmptyText, unitsInReview } from './units.ts';

const u = (id: string, status: 'active' | 'exited' | 'inactive') => ({ id, status });

describe('dashboard unit list (EXIT-02)', () => {
  it('leaves exited units out and keeps the others in order', () => {
    assert.deepEqual(unitsInReview([u('a', 'active'), u('b', 'exited'), u('c', 'inactive'), u('d', 'active')]).map((x) => x.id), ['a', 'c', 'd']);
  });

  it('says nothing is logged when there is no unit, and that everything is locked in when every unit exited', () => {
    assert.equal(unitsEmptyText([]), NOTHING_LOGGED);
    assert.equal(unitsEmptyText([u('a', 'exited'), u('b', 'exited')]), ALL_LOCKED_IN);
    assert.equal(ALL_LOCKED_IN, "Everything you've logged is locked in. Log new learning to start its reviews.");
    assert.equal(unitsEmptyText([u('a', 'exited'), u('b', 'active')]), null);
  });
});
