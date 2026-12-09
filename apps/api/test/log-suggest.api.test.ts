/** Q-41 on real PostgreSQL: POST /api/journey/log/suggest ranks units, flags loggable ones, validates input and writes nothing. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ingestFixture, readFixture } from '../src/reference/ingest.ts';
import { call, type TestApp } from './support/harness.ts';
import { enrol, setup } from './support/workflow.ts';

const F = await readFixture(fileURLToPath(new URL('../reference/gate-cse/gate-cse-2027.1.json', import.meta.url)));
const P = 'gate-cse-2027.1.lu.';
const URL_ = '/api/journey/log/suggest';

describe('Q-41 POST /api/journey/log/suggest', () => {
  let t: TestApp;
  let token: string;

  before(async () => {
    t = await setup();
    assert.equal(await ingestFixture(t.database.handle.db, F), 'loaded'); // the 2027 version is now active
    token = await enrol(t, 'suggest-2027');
  });
  after(async () => t.close());

  it('returns ranked suggestions with titles, topics, loggable flags and matched keywords', async () => {
    const r = await call(t.app, 'POST', URL_, token, { text: 'did dijkstra and bellman ford, then deadlock' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const list = r.body.suggestions as Array<{ unitId: string; title: string; chapterTitle: string; topicIds: string[]; topicTitles: string[]; loggable: boolean; matched: string[] }>;
    assert.ok(list.length >= 2 && list.length <= 5);
    assert.equal(list[0]!.unitId, `${P}alg.traversal-shortest-paths`);
    const deadlock = list.find((s) => s.unitId === `${P}os.deadlock`)!;
    assert.equal(deadlock.loggable, false);
    assert.equal(typeof list[0]!.loggable, 'boolean');
    assert.ok(list[0]!.chapterTitle !== '' && list[0]!.topicIds.length === list[0]!.topicTitles.length && list[0]!.matched.length > 0);
  });

  it('returns an empty list for gibberish', async () => {
    const r = await call(t.app, 'POST', URL_, token, { text: 'qwerty zzzz' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { suggestions: [] });
  });

  it('rejects empty, blank, too-long and malformed bodies with 400', async () => {
    for (const body of [{ text: '' }, { text: '   ' }, { text: 'x'.repeat(501) }, {}, { text: 'ok', extra: 1 }, { text: 5 }]) {
      const r = await call(t.app, 'POST', URL_, token, body);
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 40));
    }
    assert.equal((await call(t.app, 'POST', URL_, token, { text: 'x'.repeat(500) })).status, 200);
  });

  it('requires authentication, a registered student and an active journey', async () => {
    assert.equal((await call(t.app, 'POST', URL_, 'bad-token', { text: 'dijkstra' })).status, 401);
    const stranger = await t.token('dev|suggest-unregistered');
    assert.equal((await call(t.app, 'POST', URL_, stranger, { text: 'dijkstra' })).status, 403);
    const noJourney = await t.token('dev|suggest-no-journey');
    assert.equal((await call(t.app, 'POST', '/api/me', noJourney, { timezone: 'Asia/Kolkata' })).status, 200);
    assert.equal((await call(t.app, 'POST', URL_, noJourney, { text: 'dijkstra' })).status, 404);
  });

  it('writes nothing', async () => {
    const db = t.database.handle.db;
    const count = async () => {
      const n = async (table: 'learning_session' | 'lu_state' | 'journey' | 'day_ledger' | 'readiness_snapshot' | 'quiz') =>
        Number((await db.selectFrom(table).select((eb) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);
      return [await n('learning_session'), await n('lu_state'), await n('journey'), await n('day_ledger'), await n('readiness_snapshot'), await n('quiz')];
    };
    const before_ = await count();
    for (const text of ['kruskal prim', 'subnetting', 'nothing matches this']) assert.equal((await call(t.app, 'POST', URL_, token, { text })).status, 200);
    assert.deepEqual(await count(), before_);
  });
});
