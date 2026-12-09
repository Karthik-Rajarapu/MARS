/**
 * `npm run suggest:eval -w apps/api [-- --runs N] [--delay-ms N]`: the Q-41 evaluation set through the keyword matcher and, when
 * GEMINI_API_KEY is set, through Gemini, printing top-1 and top-3 per author group side by side.
 *
 * By hand only, never in CI: it calls Google with the 30 evaluation texts (synthetic study logs, no student data).
 * Gemini may ignore temperature 0, so --runs N (default 1) repeats the Gemini pass and prints the min and max per group.
 * Gemini numbers are what a student would see: Gemini's list, or the keyword list when Gemini fell back; each run
 * prints how many cases Gemini actually answered. --delay-ms N (default 0) waits N ms between Gemini calls, for
 * free-tier rate limits.
 * Prints only accuracy, misses' unit ids and fallback reason counts: never the model's raw output or the key.
 */
import { GeminiSuggester, type FallbackReason } from '../src/services/gemini-suggest.ts';
import { KeywordSuggester } from '../src/services/suggest.ts';
import { byGroup, loadEvalCases, loadGateCse2027, ratio, scoreCase, type Accuracy, type EvalRow } from './suggest-eval-lib.ts';

function fail(message: string): never {
  console.error(`suggest:eval: ${message}`);
  process.exit(1);
}

function intArg(argv: readonly string[], flag: string, fallback: number, min: number, max: number): number {
  const i = argv.indexOf(flag);
  if (i === -1) return fallback;
  const n = Number(argv[i + 1]);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${flag} must be an integer from ${min} to ${max}`);
  return n;
}

const env = process.env;
if (env['CI'] !== undefined && env['CI'] !== '' && env['CI'] !== 'false') fail('refusing to run in CI: it calls the Gemini API.');
const argv = process.argv.slice(2);
const runs = intArg(argv, '--runs', 1, 1, 20);
// Free-tier quotas answer bursts with 429/503: --delay-ms spaces the Gemini calls out.
const delayMs = intArg(argv, '--delay-ms', 0, 0, 600_000);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Nearest-rank percentile in whole milliseconds (p50 is the median). */
function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
}

const { units, keywords } = await loadGateCse2027();
const cases = await loadEvalCases();
const keywordRows = cases.map((c) => scoreCase(c, new KeywordSuggester().suggest(c.text, units, keywords).map((s) => s.unitId)));
const keywordGroups = byGroup(keywordRows);

const apiKey = env['GEMINI_API_KEY']?.trim() ?? '';
const geminiRuns: Array<{ rows: EvalRow[]; fallbacks: Map<string, number> }> = [];
if (apiKey !== '') {
  const model = env['GEMINI_MODEL']?.trim() ?? '';
  if (model === '') fail('GEMINI_MODEL is required with GEMINI_API_KEY (there is no default model).');
  const timeoutMs = Number(env['SUGGEST_LLM_TIMEOUT_MS']?.trim() || '3000');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) fail('SUGGEST_LLM_TIMEOUT_MS must be an integer in [100, 30000]');
  console.log(`Gemini model ${model}, timeout ${timeoutMs} ms, ${runs} run(s), ${delayMs} ms between calls. Sends the ${cases.length} evaluation texts and the unit list to Google.`);
  for (let run = 1; run <= runs; run += 1) {
    const fallbacks = new Map<string, number>();
    const suggester = new GeminiSuggester({ apiKey, model, timeoutMs }, { onFallback: (reason: FallbackReason, status?: number) => {
      const key = status === undefined ? reason : `${reason} ${status}`;
      fallbacks.set(key, (fallbacks.get(key) ?? 0) + 1);
    } });
    const rows: EvalRow[] = [];
    let answered = 0;
    const latencies: number[] = [];
    for (const [i, c] of cases.entries()) {
      if ((run > 1 || i > 0) && delayMs > 0) await sleep(delayMs); // between every two calls, across runs too
      const started = performance.now();
      const result = await suggester.suggest(c.text, units, keywords); // sequential: stay under rate limits
      latencies.push(performance.now() - started); // the whole call, including a timeout or keyword fallback
      if (result.source === 'gemini') answered += 1;
      rows.push(scoreCase(c, result.suggestions.map((s) => s.unitId)));
    }
    geminiRuns.push({ rows, fallbacks });
    const fb = [...fallbacks].map(([k, v]) => `${k}: ${v}`).join(', ');
    console.log(`  run ${run}: Gemini answered: ${answered}/${cases.length}, latency median ${percentile(latencies, 50)} ms, p95 ${percentile(latencies, 95)} ms`);
    console.log(`  run ${run}: fallbacks to keywords ${fb === '' ? 'none' : fb}`);
  }
} else {
  console.log('GEMINI_API_KEY is not set: keyword matcher only.');
}

const range = (values: number[], n: number): string => {
  if (n === 0) return 'n/a';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return lo === hi ? ratio(lo, n) : `${ratio(lo, n)} to ${ratio(hi, n)}`;
};

console.log('');
console.log(`${'group'.padEnd(12)} ${'n'.padStart(3)}  ${'keywords top-1'.padEnd(16)} ${'keywords top-3'.padEnd(16)}${geminiRuns.length > 0 ? `  ${`gemini top-1${runs > 1 ? ' (min to max)' : ''}`.padEnd(30)} gemini top-3${runs > 1 ? ' (min to max)' : ''}` : ''}`);
keywordGroups.forEach(({ group, acc }, i) => {
  const geminiAcc: Accuracy[] = geminiRuns.map((r) => byGroup(r.rows)[i]!.acc);
  const gemini = geminiRuns.length === 0 ? '' : `  ${range(geminiAcc.map((a) => a.top1), acc.n).padEnd(30)} ${range(geminiAcc.map((a) => a.top3), acc.n)}`;
  console.log(`${group.padEnd(12)} ${String(acc.n).padStart(3)}  ${ratio(acc.top1, acc.n).padEnd(16)} ${ratio(acc.top3, acc.n).padEnd(16)}${gemini}`);
});

const lastGemini = geminiRuns.at(-1);
if (lastGemini !== undefined) {
  console.log('');
  console.log('Top-3 misses, last Gemini run (expected ids; got ids):');
  for (const r of lastGemini.rows.filter((r) => !r.top3)) console.log(`  [${r.c.author}] expected ${r.c.expected.join(',')}; got ${r.got.slice(0, 3).join(',') || '(none)'}`);
}
