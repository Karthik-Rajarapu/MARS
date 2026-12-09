/** Q-41 on real PostgreSQL: POST /api/journey/log/suggest ranks units, flags loggable ones, validates input and writes nothing. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ingestFixture, readFixture } from '../src/reference/ingest.ts';
import { GeminiSuggester, type FetchLike } from '../src/services/gemini-suggest.ts';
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
    assert.deepEqual(r.body, { source: 'keywords', suggestions: [] });
  });

  it('says the keyword matcher produced the list when SUGGEST_LLM is off (the default)', async () => {
    const r = await call(t.app, 'POST', URL_, token, { text: 'kruskal prim' });
    assert.equal(r.body.source, 'keywords');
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

describe('Q-41 POST /api/journey/log/suggest with the Gemini layer (fake fetch, no network)', () => {
  let t: TestApp;
  let token: string;
  const sent: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  let answer: () => Response = () => new Response('{}', { status: 500 });
  const fakeFetch: FetchLike = async (url, init) => {
    sent.push({ url, headers: init.headers, body: init.body });
    return answer();
  };
  const geminiReply = (suggestions: unknown) =>
    new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ suggestions }) }] } }] }), { status: 200 });

  before(async () => {
    const suggester = new GeminiSuggester({ apiKey: 'test-key', model: 'test-model', timeoutMs: 1000 }, { fetch: fakeFetch });
    t = await setup({ deps: { suggester } });
    assert.equal(await ingestFixture(t.database.handle.db, F), 'loaded');
    token = await enrol(t, 'suggest-gemini');
  });
  after(async () => t.close());

  it('returns Gemini suggestions validated against the catalog, with source "gemini" and no matched terms', async () => {
    answer = () => geminiReply([{ unitId: `${P}alg.mst`, confidence: 0.9 }, { unitId: 'invented.unit', confidence: 0.8 }]);
    const r = await call(t.app, 'POST', URL_, token, { text: 'spanning trees' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.source, 'gemini');
    const list = r.body.suggestions as Array<{ unitId: string; matched: string[]; topicIds: string[] }>;
    assert.deepEqual(list.map((s) => s.unitId), [`${P}alg.mst`]);
    assert.deepEqual(list[0]!.matched, []);
    assert.ok(list[0]!.topicIds.length > 0);
  });

  it('sends only the text and the unit list: no student or journey id', async () => {
    sent.length = 0;
    answer = () => geminiReply([{ unitId: `${P}alg.mst`, confidence: 0.9 }]);
    await call(t.app, 'POST', URL_, token, { text: 'kruskal' });
    const body = sent[0]!.body;
    assert.ok(!body.includes('suggest-gemini'), 'the student subject must not be sent');
    const journey = await t.database.handle.db.selectFrom('journey').select(['id', 'user_id']).executeTakeFirstOrThrow();
    assert.ok(!body.includes(String(journey.id)) && !body.includes(String(journey.user_id)));
    assert.ok(!sent[0]!.url.includes('test-key'));
  });

  it('falls back to keywords on an HTTP error', async () => {
    answer = () => new Response('{"error":{"code":500}}', { status: 500 });
    const r = await call(t.app, 'POST', URL_, token, { text: 'kruskal prim' });
    assert.equal(r.status, 200);
    assert.equal(r.body.source, 'keywords');
    assert.equal((r.body.suggestions as Array<{ unitId: string }>)[0]!.unitId, `${P}alg.mst`);
  });
});
