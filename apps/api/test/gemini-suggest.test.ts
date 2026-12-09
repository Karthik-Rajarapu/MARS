/**
 * Q-41 Gemini layer with a fake fetch (never the network): valid answers are validated against the closed unit list,
 * and every failure falls back to the keyword matcher. Also the SUGGEST_LLM startup rules (D-18).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { suggestBanner, suggestEnv } from '../scripts/demo-lib.ts';
import { ConfigError, loadConfig } from '../src/config.ts';
import { createLogSuggester } from '../src/app.ts';
import { GEMINI_ENDPOINT, GeminiSuggester, type FallbackReason, type FetchLike } from '../src/services/gemini-suggest.ts';
import { KeywordSuggester, MAX_SUGGESTIONS, type KeywordFile, type SuggestUnit } from '../src/services/suggest.ts';

const unit = (id: string, title: string): SuggestUnit => ({ id, title, description: '', chapterTitle: `Chapter of ${id}`, topicIds: [`t.${id}`], topicTitles: [`Topic ${id}`], loggable: true });
const UNITS = ['mst', 'sp', 'hash', 'sort', 'heap', 'dp', 'greedy'].map((id) => unit(`lu.${id}`, `Unit ${id}`));
const KEYWORDS: KeywordFile = { syllabusVersionId: 'v', units: { 'lu.mst': ['kruskal', 'prim'], 'lu.sp': ['dijkstra'] } };
const SETTINGS = { apiKey: 'secret-key-123', model: 'test-model', timeoutMs: 200 };
const TEXT = 'kruskal and prim today';
const KEYWORD_IDS = new KeywordSuggester().suggest(TEXT, UNITS, KEYWORDS).map((s) => s.unitId);

const reply = (payload: unknown, finishReason = 'STOP') =>
  new Response(JSON.stringify({ candidates: [{ finishReason, content: { role: 'model', parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] } }] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

function harness(respond: (signal: AbortSignal) => Promise<Response> | Response, timeoutMs = SETTINGS.timeoutMs) {
  const calls: Array<{ url: string; init: Parameters<FetchLike>[1] }> = [];
  const reasons: Array<[FallbackReason, number | undefined]> = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond(init.signal);
  };
  const suggester = new GeminiSuggester({ ...SETTINGS, timeoutMs }, { fetch, onFallback: (r, s) => reasons.push([r, s]) });
  return { suggester, calls, reasons };
}

async function expectFallback(respond: Parameters<typeof harness>[0], reason: FallbackReason, status?: number, timeoutMs?: number) {
  const h = harness(respond, timeoutMs);
  const out = await h.suggester.suggest(TEXT, UNITS, KEYWORDS);
  assert.equal(out.source, 'keywords');
  assert.deepEqual(out.suggestions.map((s) => s.unitId), KEYWORD_IDS);
  assert.deepEqual(h.reasons, [[reason, status]]);
}

describe('Q-41 Gemini suggester (fake fetch)', () => {
  it('uses a valid answer: catalog units in confidence order, source "gemini", matched empty', async () => {
    const h = harness(() => reply({ suggestions: [{ unitId: 'lu.sp', confidence: 0.4 }, { unitId: 'lu.mst', confidence: 0.95 }] }));
    const out = await h.suggester.suggest(TEXT, UNITS, KEYWORDS);
    assert.equal(out.source, 'gemini');
    assert.deepEqual(out.suggestions.map((s) => s.unitId), ['lu.mst', 'lu.sp']);
    assert.deepEqual(out.suggestions[0], { unitId: 'lu.mst', title: 'Unit mst', chapterTitle: 'Chapter of lu.mst', topicIds: ['t.lu.mst'], topicTitles: ['Topic lu.mst'], loggable: true, matched: [] });
    assert.deepEqual(h.reasons, []);
  });

  it('sends only the text and the closed unit list, temperature 0, JSON output, key in a header only', async () => {
    const h = harness(() => reply({ suggestions: [{ unitId: 'lu.mst', confidence: 1 }] }));
    await h.suggester.suggest(TEXT, UNITS, KEYWORDS);
    const { url, init } = h.calls[0]!;
    assert.equal(url, `${GEMINI_ENDPOINT}/test-model:generateContent`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['x-goog-api-key'], SETTINGS.apiKey);
    assert.ok(!url.includes(SETTINGS.apiKey) && !init.body.includes(SETTINGS.apiKey));
    const body = JSON.parse(init.body);
    assert.deepEqual(Object.keys(body).sort(), ['contents', 'generationConfig', 'systemInstruction']);
    assert.equal(body.generationConfig.temperature, 0);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'LOW' }); // lowest level on gemini-3.8-flash
    assert.deepEqual(Object.keys(body.generationConfig).sort(), ['responseJsonSchema', 'responseMimeType', 'temperature', 'thinkingConfig']);
    const payload = JSON.parse(body.contents[0].parts[0].text);
    assert.deepEqual(Object.keys(payload).sort(), ['studentText', 'units']);
    assert.equal(payload.studentText, TEXT);
    assert.deepEqual(payload.units[0], { id: 'lu.mst', title: 'Unit mst', chapter: 'Chapter of lu.mst', topic: 'Topic lu.mst' });
    assert.equal(payload.units.length, UNITS.length);
  });

  it('drops unknown and duplicate ids and bad confidences, and caps at 5', async () => {
    const answer = [
      { unitId: 'lu.invented', confidence: 0.99 },
      { unitId: 'lu.mst', confidence: 0.9 },
      { unitId: 'lu.mst', confidence: 0.8 },
      { unitId: 'lu.sp', confidence: 1.5 },
      { unitId: 'lu.hash' },
      ...['lu.sort', 'lu.heap', 'lu.dp', 'lu.greedy', 'lu.sp'].map((unitId) => ({ unitId, confidence: 0.5 })),
    ];
    const out = await harness(() => reply({ suggestions: answer })).suggester.suggest(TEXT, UNITS, KEYWORDS);
    assert.equal(out.source, 'gemini');
    assert.deepEqual(out.suggestions.map((s) => s.unitId), ['lu.mst', 'lu.sort', 'lu.heap', 'lu.dp', 'lu.greedy']);
    assert.equal(out.suggestions.length, MAX_SUGGESTIONS);
  });

  it('falls back to keywords when only unknown ids come back', () => expectFallback(() => reply({ suggestions: [{ unitId: 'lu.invented', confidence: 1 }] }), 'empty'));
  it('falls back to keywords on an empty answer', () => expectFallback(() => reply({ suggestions: [] }), 'empty'));
  it('falls back to keywords on malformed JSON in the answer', () => expectFallback(() => reply('{"suggestions": [ {"unitId": '), 'malformed'));
  it('falls back to keywords on a wrong JSON shape', () => expectFallback(() => reply({ units: ['lu.mst'] }), 'malformed'));
  it('falls back to keywords on a non-JSON response body', () => expectFallback(() => new Response('<html>oops</html>', { status: 200 }), 'malformed'));
  it('falls back to keywords on a truncated answer (MAX_TOKENS)', () => expectFallback(() => reply({ suggestions: [{ unitId: 'lu.mst', confidence: 1 }] }, 'MAX_TOKENS'), 'malformed'));
  it('falls back to keywords on a blocked prompt (no candidates)', () => expectFallback(() => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 }), 'blocked'));
  it('falls back to keywords on HTTP 429', () => expectFallback(() => new Response('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}', { status: 429 }), 'http', 429));
  it('falls back to keywords on HTTP 500', () => expectFallback(() => new Response('{"error":{"code":500,"status":"INTERNAL"}}', { status: 500 }), 'http', 500));
  it('falls back to keywords on a network error', () =>
    expectFallback(() => {
      throw new TypeError('fetch failed');
    }, 'network'));

  it('falls back to keywords on a timeout and aborts the request', async () => {
    let aborted = false;
    const hang = (signal: AbortSignal) =>
      new Promise<Response>((_, reject) =>
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(signal.reason);
        }),
      );
    await expectFallback(hang, 'timeout', undefined, 20);
    assert.ok(aborted);
  });

  it('times out even when the fetch ignores the abort signal', () => expectFallback(() => new Promise<Response>(() => {}), 'timeout', undefined, 20));

  it('never reports the text, the raw output or the key in a fallback', async () => {
    const seen: unknown[] = [];
    const fetch: FetchLike = async () => reply(`not json ${TEXT} ${SETTINGS.apiKey}`);
    await new GeminiSuggester(SETTINGS, { fetch, onFallback: (...args) => seen.push(...args) }).suggest(TEXT, UNITS, KEYWORDS);
    assert.deepEqual(seen, ['malformed', undefined]);
  });
});

describe('Q-41 SUGGEST_LLM configuration (D-18)', () => {
  const base = { NODE_ENV: 'development', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' };
  const gemini = { ...base, SUGGEST_LLM: 'gemini', GEMINI_API_KEY: 'secret-key-123', GEMINI_MODEL: 'test-model' };

  it('defaults to off, and off makes no call', async () => {
    const config = loadConfig(base);
    assert.deepEqual(config.suggest, { mode: 'off' });
    let calls = 0;
    const original = globalThis.fetch;
    globalThis.fetch = async () => {
      calls += 1;
      throw new Error('no network in tests');
    };
    try {
      const out = await createLogSuggester(config).suggest(TEXT, UNITS, KEYWORDS);
      assert.equal(out.source, 'keywords');
      assert.deepEqual(out.suggestions.map((s) => s.unitId), KEYWORD_IDS);
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(calls, 0);
    assert.deepEqual(loadConfig({ ...base, SUGGEST_LLM: 'off', GEMINI_API_KEY: 'k' }).suggest, { mode: 'off' });
  });

  it('reads the Gemini settings, with a 3000 ms default timeout', () => {
    assert.deepEqual(loadConfig(gemini).suggest, { mode: 'gemini', apiKey: 'secret-key-123', model: 'test-model', timeoutMs: 3000 });
    const s = loadConfig({ ...gemini, SUGGEST_LLM_TIMEOUT_MS: '1500' }).suggest;
    assert.equal(s.mode === 'gemini' ? s.timeoutMs : null, 1500);
  });

  it('refuses SUGGEST_LLM=gemini in production (D-18 privacy undecided)', () => {
    assert.throws(() => loadConfig({ ...gemini, NODE_ENV: 'production', AUTH_MODE: 'oidc', OIDC_ISSUER: 'https://i', OIDC_AUDIENCE: 'a', OIDC_CLIENT_ID: 'c', TRUST_PROXY: '1' }), (e: unknown) => e instanceof ConfigError && /SUGGEST_LLM=gemini is not allowed when NODE_ENV=production/.test(e.message));
  });

  it('refuses gemini without a key or a model (no default model name)', () => {
    assert.throws(() => loadConfig({ ...gemini, GEMINI_API_KEY: '' }), /GEMINI_API_KEY/);
    assert.throws(() => loadConfig({ ...gemini, GEMINI_MODEL: '' }), /GEMINI_MODEL/);
    assert.throws(() => loadConfig({ ...gemini, GEMINI_MODEL: 'a/b?key=x' }), /GEMINI_MODEL/);
  });

  it('refuses unknown modes and bad timeouts, and never echoes the key', () => {
    assert.throws(() => loadConfig({ ...base, SUGGEST_LLM: 'openai' }), /SUGGEST_LLM must be off or gemini/);
    for (const v of ['0', 'abc', '99999999']) {
      assert.throws(() => loadConfig({ ...gemini, SUGGEST_LLM_TIMEOUT_MS: v }), (e: unknown) => e instanceof ConfigError && /SUGGEST_LLM_TIMEOUT_MS/.test(e.message) && !e.message.includes('secret-key-123'));
    }
  });

  it('demo:server passes the four settings through when set, and its banner never shows the key', () => {
    const env = { ...gemini, SUGGEST_LLM_TIMEOUT_MS: '2000', OTHER: 'x', DATABASE_URL: 'postgres://y' };
    assert.deepEqual(suggestEnv(env), { SUGGEST_LLM: 'gemini', GEMINI_API_KEY: 'secret-key-123', GEMINI_MODEL: 'test-model', SUGGEST_LLM_TIMEOUT_MS: '2000' });
    assert.deepEqual(suggestEnv(base), {});
    assert.ok(!suggestBanner(env).includes('secret-key-123') && suggestBanner(env).includes('test-model'));
    assert.match(suggestBanner(base), /keywords only/);
  });

  it('builds a Gemini suggester only when configured', () => {
    assert.ok(createLogSuggester(loadConfig(gemini)) instanceof GeminiSuggester);
    assert.ok(!(createLogSuggester(loadConfig(base)) instanceof GeminiSuggester));
  });
});
