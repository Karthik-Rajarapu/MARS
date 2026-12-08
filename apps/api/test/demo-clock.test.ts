/**
 * Dev-only demo clock (POST /api/dev/clock/advance). It exists only outside production, with AUTH_MODE=dev and
 * DEMO_CLOCK=enabled; it moves the one injected clock forward by whole days, so the student's local date (A-01)
 * advances and the day ledger opens and closes days as usual (DEBT-01). Stored facts never change.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, loadConfig } from '../src/config.ts';
import { createDemoClock } from '../src/time.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, TestClock, type TestApp } from './support/harness.ts';
import { dashboard, DAY0, enrol, journeyIdOf, logUnits, middayOf, setup, TZ } from './support/workflow.ts';

const ENABLED = { DEMO_CLOCK: 'enabled' };
const ADVANCE = '/api/dev/clock/advance';
const SEARCH = 'lu.alg.binary-search-sorting';
const PRODUCTION = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x', TRUST_PROXY: '1', OIDC_ISSUER: 'https://issuer.example', OIDC_AUDIENCE: 'mars', OIDC_CLIENT_ID: 'web' };

/** "14:30" in the student's timezone. */
function localTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

describe('demo clock: configuration (never in production; dev sign-in only)', () => {
  it('is off when DEMO_CLOCK is unset', () => {
    assert.equal(loadConfig({ NODE_ENV: 'development', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' }).demoClock, false);
  });

  it('startup is refused with NODE_ENV=production and DEMO_CLOCK=enabled, even with AUTH_MODE=dev', () => {
    assert.throws(() => loadConfig({ ...PRODUCTION, ...ENABLED }), (e: unknown) => e instanceof ConfigError && /DEMO_CLOCK=enabled is not allowed when NODE_ENV=production/.test(e.message));
    assert.throws(() => loadConfig({ ...PRODUCTION, ...ENABLED, AUTH_MODE: 'dev' }), (e: unknown) => e instanceof ConfigError && /DEMO_CLOCK/.test(e.message));
    assert.equal(loadConfig(PRODUCTION).demoClock, false);
  });

  it('is refused without dev sign-in, and for any value other than "enabled"', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'development', DATABASE_URL: 'postgres://x', OIDC_ISSUER: 'https://i', OIDC_AUDIENCE: 'a', OIDC_CLIENT_ID: 'c', ...ENABLED }), /requires AUTH_MODE=dev/);
    for (const value of ['true', '1', 'Enabled']) {
      assert.throws(() => loadConfig({ NODE_ENV: 'development', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x', DEMO_CLOCK: value }), /DEMO_CLOCK must be unset or "enabled"/);
    }
  });

  it('moves only forward by whole days and reads the injected clock, not its own (A-01)', () => {
    const base = new TestClock('2026-10-01T09:00:00Z');
    const clock = createDemoClock(base.now);
    assert.equal(clock.now().toISOString(), '2026-10-01T09:00:00.000Z');
    for (const days of [0, -1, 1.5, Number.NaN]) assert.throws(() => clock.advanceDays(days), RangeError);
    assert.equal(clock.advanceDays(2).toISOString(), '2026-10-03T09:00:00.000Z');
    base.set('2026-10-01T10:00:00Z');
    assert.equal(clock.now().toISOString(), '2026-10-03T10:00:00.000Z', 'the offset sits on top of the injected clock');
  });
});

describe('demo clock: the route is absent unless enabled', () => {
  let t: TestApp;
  before(async () => {
    t = await setup();
  });
  after(async () => t.close());

  it('returns 404 when DEMO_CLOCK is unset, and the date does not move', async () => {
    const token = await enrol(t, 'nadia');
    const r = await call(t.app, 'POST', ADVANCE, token, { days: 1 });
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'not_found');
    assert.equal((await dashboard(t, token)).today, DAY0);
  });

  it('the public config reports demoClock false when DEMO_CLOCK is unset', async () => {
    assert.equal((await call(t.app, 'GET', '/api/config', null)).body.demoClock, false);
  });
});

describe('demo clock: the public config flag (A-01)', () => {
  it('is true only when the route exists', async () => {
    const t = await setup({ env: ENABLED });
    try {
      assert.equal((await call(t.app, 'GET', '/api/config', null)).body.demoClock, true);
    } finally {
      await t.close();
    }
  });

  it('is false in production, where DEMO_CLOCK=enabled is refused at startup', async () => {
    const { DATABASE_URL: _unused, ...production } = PRODUCTION;
    const t = await setup({ env: { ...production, AUTH_MODE: 'oidc' } });
    try {
      assert.equal(t.config.environment, 'production');
      const r = await call(t.app, 'GET', '/api/config', null);
      assert.equal(r.status, 200);
      assert.equal(r.body.demoClock, false);
      assert.equal((await call(t.app, 'POST', ADVANCE, null, { days: 1 })).status, 404);
    } finally {
      await t.close();
    }
    assert.throws(() => loadConfig({ ...PRODUCTION, ...ENABLED, AUTH_MODE: 'dev' }), ConfigError);
  });
});

describe('demo clock: advancing on a running app (A-01, DEBT-01)', () => {
  let t: TestApp;
  let token: string;
  before(async () => {
    t = await setup({ env: ENABLED });
    token = await enrol(t, 'omar');
  });
  after(async () => t.close());

  it('requires a valid token', async () => {
    assert.equal((await call(t.app, 'POST', ADVANCE, null, { days: 1 })).status, 401);
    assert.equal((await call(t.app, 'POST', ADVANCE, 'not-a-token', { days: 1 })).status, 401);
    assert.equal((await dashboard(t, token)).today, DAY0, 'no unauthenticated clock change');
  });

  it('refuses a zero, backward, fractional or too large advance, and the date does not move', async () => {
    for (const days of [0, -1, 1.5, 31]) {
      const r = await call(t.app, 'POST', ADVANCE, token, { days });
      assert.equal(r.status, 400, `days ${days}`);
    }
    assert.equal((await call(t.app, 'POST', ADVANCE, token, { days: '1' })).status, 400, 'no type coercion');
    assert.equal((await dashboard(t, token)).today, DAY0);
  });

  it('advancing 2 days moves today by 2 and keeps the local time of day (A-01)', async () => {
    const r = await call(t.app, 'POST', ADVANCE, token, { days: 2 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.today, '2026-10-03');
    assert.equal(r.body.now, new Date(Date.parse(middayOf(0)) + 2 * 86_400_000).toISOString());
    assert.equal(localTime(r.body.now), localTime(middayOf(0)));
    assert.equal((await dashboard(t, token)).today, '2026-10-03');
  });
});

describe('demo clock: Day 0 log, advance 1 day, Day 1 quiz (DEBT-01, A-01)', () => {
  let t: TestApp;
  let token: string;
  before(async () => {
    t = await setup({ env: ENABLED });
    token = await enrol(t, 'priya');
  });
  after(async () => t.close());

  it('shows the Day 1 required quiz, leaves stored facts unchanged, and replays cleanly', async () => {
    assert.equal((await logUnits(t, token, [SEARCH])).status, 200);
    const journeyId = await journeyIdOf(t, token);
    const db = t.database.handle.db;
    const facts = async () => ({
      sessions: await db.selectFrom('learning_session').select(['id', 'logged_on', 'logged_at']).where('journey_id', '=', journeyId).orderBy('id').execute(),
    });
    const before = await facts();
    assert.equal(before.sessions.length, 1);
    assert.equal(before.sessions[0]!.logged_on, DAY0);

    const r = await call(t.app, 'POST', ADVANCE, token, { days: 1 });
    assert.equal(r.status, 200);
    assert.equal(r.body.today, '2026-10-02');
    assert.deepEqual(await facts(), before, 'advancing the clock writes nothing and changes no stored fact');

    const d = await dashboard(t, token);
    assert.equal(d.today, '2026-10-02');
    assert.equal(d.debt.outstanding, 0, 'closing Day 0 creates no debt (DEBT-01, Q-33)');
    assert.deepEqual(d.requiredToday, { dueLearningUnitIds: [SEARCH], resolved: false, primarySubmitted: false });
    assert.equal(d.nextAction.kind, 'take_primary_quiz');
    assert.deepEqual(await facts(), before, 'the Day 0 log keeps its original timestamp');

    const report = await verifyJourney(db, journeyId);
    assert.deepEqual(report.mismatches, []);
  });
});
