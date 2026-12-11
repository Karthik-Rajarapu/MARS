/**
 * JRN-01 attempt-date bounds on real PostgreSQL: after today (existing rule) and at most ATTEMPT_HORIZON_YEARS
 * (3) calendar years after today (Q-53). Today is the student's local date from the injected clock (DAY0, 2026-10-01).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalDate } from '@mars/core';
import { latestAttemptOn } from '../src/time.ts';
import { call } from './support/harness.ts';
import { setup, TZ } from './support/workflow.ts';

describe('JRN-01 / Q-53: exam attempt date bounds', () => {
  it('Q-53: latestAttemptOn is the same calendar date three years on; 29 Feb maps to 28 Feb', () => {
    assert.equal(latestAttemptOn(parseLocalDate('2026-10-01')), '2029-10-01');
    assert.equal(latestAttemptOn(parseLocalDate('2026-12-12')), '2029-12-12');
    assert.equal(latestAttemptOn(parseLocalDate('2028-02-29')), '2031-02-28');
    assert.equal(latestAttemptOn(parseLocalDate('2025-02-28')), '2028-02-28');
  });

  it('accepts exactly three years after today, rejects one day later and rejects today (Q-53, JRN-01)', async () => {
    const t = await setup();
    try {
      const start = async (name: string, attemptOn: string) => {
        const token = await t.token(`dev|${name}`);
        assert.equal((await call(t.app, 'POST', '/api/me', token, { timezone: TZ })).status, 200);
        return call(t.app, 'POST', '/api/journeys', token, { examId: 'gate-cse', attemptOn });
      };

      const tooFar = await start('far-student', '2029-10-02');
      assert.equal(tooFar.status, 400);
      assert.equal((tooFar.body as { error: string }).error, 'attempt_date_too_far');
      assert.match((tooFar.body as { message: string }).message, /within 3 years of today \(on or before 2029-10-01\)/);

      const mistypedYear = await start('typo-student', '2209-12-12');
      assert.equal((mistypedYear.body as { error: string }).error, 'attempt_date_too_far');

      const notFuture = await start('today-student', '2026-10-01');
      assert.equal(notFuture.status, 400);
      assert.equal((notFuture.body as { error: string }).error, 'attempt_date_not_in_future');

      const edge = await start('edge-student', '2029-10-01');
      assert.equal(edge.status, 200, JSON.stringify(edge.body));
      assert.equal((edge.body as { attemptOn: string }).attemptOn, '2029-10-01');
    } finally {
      await t.close();
    }
  });
});
