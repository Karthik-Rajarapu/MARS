/**
 * Shared code for the stage-demo scripts (`npm run demo:seed`, `npm run demo:run`). Both drive a running server over
 * HTTP, so the server's one demo clock (DEMO_CLOCK=enabled, see DEPLOYMENT §8) is the only time source (A-01): days
 * open and close through the day ledger exactly as for a real student (DEBT-01). The database is read only to check
 * that it is fresh and to run the replay verifier, which has no HTTP route.
 *
 * Nothing here decides a score, a threshold or a state: answers are chosen from the reference fixture's answer keys
 * (the server never sends them), and every judgement printed (qualifying, cleared, next action, readiness) is the
 * server's own response.
 */
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Kysely } from 'kysely';
import { PARAMETER_SET_V2 } from '@mars/core';
import type { Database } from '../src/db/schema.ts';
import { readFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
// The result page's and dashboard's own wording (pure, type-only imports), so the scripts read exactly like the pages.
import { correctLine, exitedLines, pointsLine } from '../../web/src/result.ts';
import { unitsEmptyText, unitsInReview } from '../../web/src/units.ts';

/** The stage demo's syllabus version: GATE CSE 2027.1, ingested last by `demo:server`, so it is the active one. */
export const GATE_CSE_2027_FIXTURE = fileURLToPath(new URL('../reference/gate-cse/gate-cse-2027.1.json', import.meta.url));
export const DEMO_TIMEZONE = 'Asia/Kolkata';
export const DEMO_EXAM_ID = 'gate-cse';
/** The demo student's exam date: a fixed GATE 2027 date, so the journey looks the same on every run. */
export const DEMO_ATTEMPT_ON = '2027-02-07';
export const SEED_SUBJECT = 'demo';
export const EXIT_SUBJECT = 'exit-demo';
export const REHEARSAL_SUBJECT = 'demo-rehearsal';
export const REHEARSAL_EXIT_SUBJECT = 'demo-exit-rehearsal';
/** The chapters logged on Day 0 of the rehearsal, in this order: Computer Networks, then Algorithms. */
export const DEMO_CHAPTERS = ['gate-cse-2027.1.cn', 'gate-cse-2027.1.alg'] as const;
/** The unit shown exiting: the one unit of 2027.1 with enough L3 and L4 PYQs to exit (Q-38, Q-40, N_MIN). */
export const EXIT_UNIT = 'gate-cse-2027.1.lu.alg.asymptotics';
/** EXIT-01's Day-21 minimum, from the parameter set (D-03 §13 reuses interval.minCycleDays). */
const EXIT_MIN_DAY = PARAMETER_SET_V2.interval.minCycleDays;

export type Print = (line: string) => void;

/** An unexpected response: the step that failed, what was expected and what came back. */
export class DemoStepError extends Error {
  readonly step: string;
  readonly expected: string;
  readonly got: unknown;
  constructor(step: string, expected: string, got: unknown) {
    super(`${step} failed: expected ${expected}; got ${typeof got === 'string' ? got : JSON.stringify(got)}`);
    this.name = 'DemoStepError';
    this.step = step;
    this.expected = expected;
    this.got = got;
  }
}

/** The Q-41 suggestion settings demo:server passes to the API, when set in its environment. */
export const SUGGEST_ENV_VARS = ['SUGGEST_LLM', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'SUGGEST_LLM_TIMEOUT_MS'] as const;

export function suggestEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of SUGGEST_ENV_VARS) {
    const value = env[key];
    if (value !== undefined && value !== '') out[key] = value;
  }
  return out;
}

/** One banner line describing the suggester; never includes the key. */
export function suggestBanner(env: Readonly<Record<string, string | undefined>>): string {
  return env['SUGGEST_LLM'] === 'gemini'
    ? `log suggestions: Gemini (${env['GEMINI_MODEL'] ?? 'GEMINI_MODEL not set'}), keyword fallback; the student's text is sent to Google`
    : 'log suggestions: keywords only (set SUGGEST_LLM=gemini, GEMINI_API_KEY and GEMINI_MODEL to try Gemini)';
}

/**
 * A command line with environment variables, ready to paste into the shell demo:server runs in: PowerShell on
 * Windows (`$env:NAME='value'; …`), a POSIX shell elsewhere (`NAME=value … command`). Values are quoted for that shell.
 * In PowerShell the variables stay set in that terminal afterwards.
 */
export function pasteCommand(platform: NodeJS.Platform, vars: readonly (readonly [string, string])[], command: string): string {
  if (platform === 'win32') {
    const sets = vars.map(([name, value]) => `$env:${name}='${value.replaceAll("'", "''")}'`);
    return [...sets, command].join('; ');
  }
  const quote = (value: string) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`);
  return [...vars.map(([name, value]) => `${name}=${quote(value)}`), command].join(' ');
}

/**
 * How to start `npm <args>` without `shell: true` plus an args array, which Node deprecates (DEP0190). Under
 * `npm run`, npm_execpath names npm's own JavaScript entry point, which runs with this Node on every platform.
 * Without it, Windows needs a shell for npm.cmd: the command is then one string with no args array.
 */
export function npmInvocation(platform: NodeJS.Platform, nodePath: string, npmExecPath: string | undefined, args: readonly string[]): { command: string; args: string[]; shell: boolean } {
  if (npmExecPath !== undefined && /\.[cm]?js$/.test(npmExecPath)) return { command: nodePath, args: [npmExecPath, ...args], shell: false };
  if (platform === 'win32') return { command: ['npm', ...args].join(' '), args: [], shell: true };
  return { command: 'npm', args: [...args], shell: false };
}

/** Why the scripts must not run in this environment, or null. Mirrors the server's own demo-clock guard. */
export function demoRefusal(env: Readonly<Record<string, string | undefined>>): string | null {
  if (env['NODE_ENV'] === 'production') return 'Refusing to run: NODE_ENV is production. The demo scripts are for a throwaway development database only.';
  if (env['DEMO_CLOCK'] !== 'enabled') return 'Refusing to run: DEMO_CLOCK is not enabled. Start the server with NODE_ENV=development AUTH_MODE=dev DEMO_CLOCK=enabled and run this script with the same settings.';
  return null;
}

export async function studentCount(db: Kysely<Database>): Promise<number> {
  const row = await db.selectFrom('app_user').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
  return Number(row.n);
}

// ── HTTP ──────────────────────────────────────────────────────────────────────────────────────────

interface Response {
  readonly status: number;
  readonly body: any;
}

export class DemoClient {
  token = '';
  readonly baseUrl: string;
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async request(method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const response = await fetch(new URL(path, this.baseUrl), {
      method,
      headers: { ...(this.token === '' ? {} : { authorization: `Bearer ${this.token}` }), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON: keep the text, so a failure report shows what came back
    }
    return { status: response.status, body: parsed };
  }

  /** Sends the request and stops the step unless the status is the expected one. */
  async expect(step: string, status: number, method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>): Promise<any> {
    let r: Response;
    try {
      r = await this.request(method, path, body, headers);
    } catch (error) {
      throw new DemoStepError(step, `a response from ${this.baseUrl}`, `no response (${(error as Error).message}). Is the server running?`);
    }
    if (r.status !== status) {
      const hint = r.status === 404 && path.startsWith('/api/dev/') ? ' (the server has no demo routes: start it with NODE_ENV=development AUTH_MODE=dev DEMO_CLOCK=enabled)' : '';
      throw new DemoStepError(step, `HTTP ${status} from ${method} ${path}${hint}`, { status: r.status, body: r.body });
    }
    return r.body;
  }
}

export function check(step: string, ok: boolean, expected: string, got: unknown): void {
  if (!ok) throw new DemoStepError(step, expected, got);
}

function fail(message: string): never {
  throw new Error(message);
}

// ── Reference data ──────────────────────────────────────────────────────────────────────────────

export interface DemoReference {
  readonly fixture: ReferenceFixture;
  /** The loggable learning units of each demo chapter (Q-39: those with an L1 question), in fixture order. */
  readonly unitsOf: (chapterId: string) => { id: string; title: string; topicIds: readonly string[] }[];
  readonly unit: (unitId: string) => { id: string; title: string; topicIds: readonly string[] };
  readonly chapterTitle: (chapterId: string) => string;
  readonly answerKey: ReadonlyMap<string, number>;
  readonly optionCount: ReadonlyMap<string, number>;
}

export async function loadDemoReference(path: string = GATE_CSE_2027_FIXTURE): Promise<DemoReference> {
  const fixture = await readFixture(path);
  const chapterOfTopic = new Map(fixture.chapters.flatMap((c) => c.topics.map((t) => [t.id, c.id] as const)));
  const loggable = new Set(fixture.questions.filter((q) => q.level === 1).flatMap((q) => q.learningUnitIds));
  return {
    fixture,
    unitsOf: (chapterId) => fixture.learningUnits.filter((u) => loggable.has(u.id) && u.topicIds.some((t) => chapterOfTopic.get(t) === chapterId)),
    unit: (unitId) => fixture.learningUnits.find((u) => u.id === unitId) ?? fail(`Learning unit ${unitId} is not in the reference fixture`),
    chapterTitle: (chapterId) => fixture.chapters.find((c) => c.id === chapterId)?.title ?? chapterId,
    answerKey: new Map(fixture.questions.map((q) => [q.id, q.answer])),
    optionCount: new Map(fixture.questions.map((q) => [q.id, q.options.length])),
  };
}

/**
 * How the script answers a quiz. "Wrong" picks the option after the key, so every question is answered (none blank).
 * - all-correct: every answer is the key.
 * - all-wrong: every answer is wrong.
 * - odd-correct: questions 1, 3, 5, … (in the order the server lists them) are correct; 2, 4, 6, … are wrong.
 */
export type AnswerPattern = 'all-correct' | 'all-wrong' | 'odd-correct';

export const PATTERN_WORDS: Record<AnswerPattern, string> = {
  'all-correct': 'every question answered correctly',
  'all-wrong': 'every question answered wrongly',
  'odd-correct': 'questions 1, 3, 5, … answered correctly and questions 2, 4, 6, … answered wrongly',
};

export function answersFor(reference: DemoReference, questionIds: readonly string[], pattern: AnswerPattern) {
  return {
    answers: questionIds.map((questionId, i) => {
      const key = reference.answerKey.get(questionId);
      const options = reference.optionCount.get(questionId);
      if (key === undefined || options === undefined) throw new Error(`Question ${questionId} is not in the reference fixture`);
      const correct = pattern === 'all-correct' || (pattern === 'odd-correct' && i % 2 === 0);
      return { questionId, selectedOption: correct ? key : (key + 1) % options };
    }),
  };
}

// ── Wording ─────────────────────────────────────────────────────────────────────────────────────

export const percent = (value: number): string => `${Math.round(value * 100)}%`;

/** Whole days from `from` to `to`, both YYYY-MM-DD local dates. */
export const daysFrom = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The component labels the web shows (apps/web/src/readiness.ts, RDY-03); null is labelled, never 0% (Q-36). */
const COMPONENTS = [
  { key: 'retention', label: 'Retention', missing: null, unanswered: null },
  { key: 'mastery', label: 'Mastery', missing: null, unanswered: null },
  { key: 'accuracy', label: 'Quiz accuracy', missing: null, unanswered: null },
  { key: 'pyq', label: 'PYQ Performance', missing: 'No PYQs yet', unanswered: 'No PYQs answered yet' },
  { key: 'examLevel', label: 'Exam-level performance', missing: 'No exam-level questions yet', unanswered: 'No exam-level questions answered yet' },
] as const;

function componentsLine(components: Record<string, number | string | null>): string {
  return COMPONENTS.map(({ key, label, missing, unanswered }) => {
    const value = components[key];
    if (value === 'not_answered') return `${label}: ${unanswered ?? 'not yet assessed'}`; // Q-46
    return value === null || value === undefined ? `${label}: ${missing ?? 'not yet assessed'}` : `${label} ${percent(value as number)}`;
  }).join(' · ');
}

function readinessWords(readiness: any): string {
  return readiness.status === 'assessed' ? `${percent(readiness.overall)} overall` : 'not yet assessed';
}

function clearedWords(cleared: string | null): string {
  if (cleared === 'required_assessment') return "today's required review";
  if (cleared === 'debt_item') return 'one backlog item';
  return 'nothing';
}

// ── Shared steps ─────────────────────────────────────────────────────────────────────────────────

interface Journey {
  readonly id: string;
  readonly startedOn: string;
}

/** Signs in as `subject`, registers in the demo timezone and starts the GATE CSE journey. Stops if `subject` exists. */
async function enrol(client: DemoClient, step: string, subject: string, print: Print): Promise<Journey> {
  const { accessToken } = await client.expect(step, 200, 'POST', '/api/dev/token', { subject });
  client.token = accessToken;
  const existing = await client.request('GET', '/api/me');
  check(step, existing.status === 404, `no student called "${subject}" yet (use a fresh database)`, { status: existing.status, body: existing.body });
  await client.expect(step, 200, 'POST', '/api/me', { timezone: DEMO_TIMEZONE });
  const journey = await client.expect(step, 200, 'POST', '/api/journeys', { examId: DEMO_EXAM_ID, attemptOn: DEMO_ATTEMPT_ON });
  print(`  Signed in as "${subject}" (timezone ${DEMO_TIMEZONE}) and started ${journey.examName}, exam on ${journey.attemptOn}.`);
  return { id: journey.id, startedOn: journey.startedOn };
}

/** Logs every learning unit of the demo chapters, one session per chapter. */
async function logDemoChapters(client: DemoClient, step: string, reference: DemoReference, print: Print): Promise<void> {
  for (const chapterId of DEMO_CHAPTERS) {
    const units = reference.unitsOf(chapterId);
    const body = {
      topicIds: [...new Set(units.flatMap((u) => u.topicIds))],
      learningUnitIds: units.map((u) => u.id),
      whatLearned: `Studied the ${reference.chapterTitle(chapterId)} chapter and solved its exercises.`,
      source: 'Textbook',
      perceivedDifficulty: 'medium',
      depth: 'working',
    };
    const logged = await client.expect(step, 200, 'POST', '/api/journey/learning-sessions', body, { 'idempotency-key': randomUUID() });
    check(step, logged.units.length === units.length && logged.units.every((u: any) => u.outcome === 'cycle_started'), `a new review cycle for each of the ${units.length} units`, logged.units);
    const firstReviews = [...new Set(logged.units.map((u: any) => u.nextDueOn))].join(', ');
    print(`  Logged ${units.length} ${reference.chapterTitle(chapterId)} units on ${logged.loggedOn}: ${units.map((u) => u.title).join(', ')}. First review: ${firstReviews}.`);
  }
}

async function dashboard(client: DemoClient, step: string): Promise<any> {
  return client.expect(step, 200, 'GET', '/api/journey/dashboard');
}

async function advance(client: DemoClient, step: string, days: number, journey: Journey, print: Print, why: string): Promise<string> {
  const moved = await client.expect(step, 200, 'POST', '/api/dev/clock/advance', { days });
  print(`  Demo clock moved forward ${days} ${days === 1 ? 'day' : 'days'} (${why}): today is ${moved.today}, Day ${daysFrom(journey.startedOn, moved.today)} of the journey.`);
  return moved.today;
}

function nextActionLine(d: any): string {
  return `  Next action (${d.nextAction.kind}): "${d.nextAction.message}"`;
}

async function takePrimaryQuiz(client: DemoClient, step: string, reference: DemoReference, pattern: AnswerPattern, print: Print): Promise<any> {
  const quiz = await client.expect(step, 200, 'POST', '/api/journey/quizzes', { kind: 'primary' });
  check(step, quiz.questions.length > 0, 'a quiz with at least one question', quiz);
  print(`  Built today's review quiz: ${quiz.questions.length} questions, about ${Math.max(1, Math.round(quiz.estimatedSeconds / 60))} min. Answers: ${PATTERN_WORDS[pattern]}.`);
  const result = await client.expect(step, 200, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, answersFor(reference, quiz.questions.map((q: any) => q.questionId), pattern));
  // As on the result page: "X of Y correct", then the score, then the points line when a question is worth other than 1.
  const points = pointsLine(result, quiz);
  print(`  Result: ${correctLine(result)}. Score ${percent(result.score)}${points === null ? '.' : ` · ${points}`}`);
  print(`  Qualifying: ${result.qualifying ? 'yes' : 'no'}. Cleared: ${clearedWords(result.cleared)}.`);
  return result;
}

// ── The exit path (EXIT-01, Q-43, Q-45) ──────────────────────────────────────────────────────────

function levelsWords(questions: readonly { level: number }[]): string {
  const counts = new Map<number, number>();
  for (const q of questions) counts.set(q.level, (counts.get(q.level) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => b - a).map(([level, n]) => `${n} × L${level}`).join(', ');
}

/** Takes today's review quiz with every answer correct and returns the exit unit's line of the result. */
async function takeExitUnitReview(client: DemoClient, step: string, reference: DemoReference, print: Print): Promise<{ result: any; unit: any }> {
  const quiz = await client.expect(step, 200, 'POST', '/api/journey/quizzes', { kind: 'primary' });
  const result = await client.expect(step, 200, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, answersFor(reference, quiz.questions.map((q: any) => q.questionId), 'all-correct'));
  check(step, result.qualifying && result.cleared === 'required_assessment', "a qualifying quiz that clears today's required review", { qualifying: result.qualifying, cleared: result.cleared });
  const unit = result.units.find((u: any) => u.learningUnitId === EXIT_UNIT);
  check(step, unit !== undefined, `the result to cover ${EXIT_UNIT}`, result.units);
  print(`  Review quiz: ${quiz.questions.length} questions (${levelsWords(quiz.questions)}), every answer correct. ${correctLine(result)}. Mastery ${unit.masteryBefore} → ${unit.masteryAfter}.`);
  return { result, unit };
}

/**
 * Enrols `subject`, logs only the exit unit today, and takes each review before the Day-21 minimum with every answer
 * correct, moving the clock to the dashboard's own next review date each time (no date is assumed). Stops on the day
 * before the first review on or after Day 21, the one that can exit (EXIT-01), and returns that review's date.
 */
async function driveToExitEve(client: DemoClient, step: string, subject: string, reference: DemoReference, print: Print): Promise<{ journey: Journey; exitReviewOn: string }> {
  const journey = await enrol(client, step, subject, print);
  const unit = reference.unit(EXIT_UNIT);
  const logged = await client.expect(step, 200, 'POST', '/api/journey/learning-sessions', {
    topicIds: unit.topicIds,
    learningUnitIds: [unit.id],
    whatLearned: 'Worked through asymptotic notation, recurrences and the master theorem.',
    source: 'Textbook',
    perceivedDifficulty: 'medium',
    depth: 'working',
  }, { 'idempotency-key': randomUUID() });
  check(step, logged.units.length === 1 && logged.units[0].outcome === 'cycle_started', `a new review cycle for ${unit.title}`, logged.units);
  print(`  Logged only ${unit.title} on ${logged.loggedOn} (Day 0). First review: ${logged.units[0].nextDueOn}.`);
  for (let review = 1; review <= 6; review++) {
    const d = await dashboard(client, step);
    check(step, d.nextReviewOn !== null, 'a next review date', d.nextReviewOn);
    const day = daysFrom(journey.startedOn, d.nextReviewOn);
    if (day >= EXIT_MIN_DAY) {
      const eve = daysFrom(d.today, d.nextReviewOn) - 1;
      if (eve > 0) await advance(client, step, eve, journey, print, `to the day before the Day-${day} review`);
      return { journey, exitReviewOn: d.nextReviewOn };
    }
    await advance(client, step, daysFrom(d.today, d.nextReviewOn), journey, print, `to the Day-${day} review`);
    const { unit: line } = await takeExitUnitReview(client, step, reference, print);
    check(step, !line.exited && line.masteryAfter === review, `${unit.title} at L${review}, not exited`, line);
  }
  throw new DemoStepError(step, `a review on or after Day ${EXIT_MIN_DAY} within six reviews`, 'none');
}

/** Takes the exit review (today), and checks the exit on the result and on the dashboard (EXIT-02, USER_FLOWS F11). */
async function takeExitReview(client: DemoClient, db: Kysely<Database>, step: string, reference: DemoReference, journey: Journey, print: Print): Promise<void> {
  const { result, unit } = await takeExitUnitReview(client, step, reference, print);
  check(step, unit.exited === true && unit.nextDueOn === null, `${reference.unit(EXIT_UNIT).title} exited, with no next review`, unit);
  for (const line of exitedLines(result.units)) print(`  Result page: "${line}"`);
  const d = await dashboard(client, step);
  const listed = unitsInReview(d.units).map((u: any) => u.learningUnitId);
  check(step, !listed.includes(EXIT_UNIT) && d.nextAction.kind === 'log_learning', 'the unit left out of the dashboard list, next action log_learning', { listed, nextAction: d.nextAction });
  print(`  Dashboard: ${unitsEmptyText(d.units) ?? `${listed.length} units under review`}`);
  print(nextActionLine(d));
  const report = await verifyJourney(db, journey.id);
  check(step, report.mismatches.length === 0, 'zero mismatches', report.mismatches);
  print(`  Replay: rebuilt the journey from its ${report.events} stored events: ${report.mismatches.length} mismatches.`);
}

// ── demo:seed ────────────────────────────────────────────────────────────────────────────────────

export interface DemoOptions {
  readonly baseUrl: string;
  readonly db: Kysely<Database>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly print: Print;
  readonly reference?: DemoReference;
}

export interface SeedOutcome {
  /** The demo clock's date when the seed ends: the day before exit-demo's Day-21 review, and demo's Day 0. */
  readonly today: string;
  readonly exitReviewOn: string;
}

/**
 * Seeds the stage on a fresh database (GATE CSE 2027.1):
 * - "exit-demo" logs only the asymptotics unit and is driven through its reviews before Day 21, all correct, following
 *   the dashboard's next review date. It stops the day before its Day-21 review.
 * - "demo", the main student, enrols on that last day with nothing logged.
 * Prints both names, the demo-clock date and what "Next day" does for each.
 */
export async function seedDemo(options: DemoOptions): Promise<SeedOutcome> {
  const { db, env, print } = options;
  const refusal = demoRefusal(env);
  if (refusal !== null) throw new DemoStepError('Seed', 'a development environment with DEMO_CLOCK=enabled', refusal);
  const students = await studentCount(db);
  if (students > 0) throw new DemoStepError('Seed', 'a fresh database with no students', `Refusing to run: the database already has ${students} ${students === 1 ? 'student' : 'students'}. Seed only a fresh, throwaway database.`);

  const reference = options.reference ?? (await loadDemoReference());
  const title = reference.unit(EXIT_UNIT).title;
  print(`Seeding the stage demo through ${options.baseUrl}`);

  print(`"${EXIT_SUBJECT}": ${title} up to the eve of its Day-21 review.`);
  const exitClient = new DemoClient(options.baseUrl);
  const { journey, exitReviewOn } = await driveToExitEve(exitClient, `Seed, ${EXIT_SUBJECT}`, EXIT_SUBJECT, reference, print);
  const eve = await dashboard(exitClient, `Seed, ${EXIT_SUBJECT}`);
  check(`Seed, ${EXIT_SUBJECT}`, eve.nextAction.kind === 'log_learning' && eve.debt.outstanding === 0, 'nothing due and no backlog on the eve of the exit review', { nextAction: eve.nextAction, debt: eve.debt });

  print(''); // a blank line between the two students' sections
  print(`"${SEED_SUBJECT}": the main student.`);
  const mainClient = new DemoClient(options.baseUrl);
  const main = await enrol(mainClient, `Seed, ${SEED_SUBJECT}`, SEED_SUBJECT, print);
  check(`Seed, ${SEED_SUBJECT}`, main.startedOn === eve.today, `"${SEED_SUBJECT}" to start on ${eve.today}`, main.startedOn);
  print('  Nothing logged.');

  const today = eve.today;
  print('');
  print(`Seeded. Students: "${EXIT_SUBJECT}" and "${SEED_SUBJECT}". The demo clock is on ${today}.`);
  print(`Pressing "Next day" moves the shared clock to ${exitReviewOn}:`);
  print(`- "${EXIT_SUBJECT}": Day ${daysFrom(journey.startedOn, exitReviewOn)}. Its review of ${title} is due; passing it locks the unit in and it leaves the review queue.`);
  print(`- "${SEED_SUBJECT}": Day ${daysFrom(main.startedOn, exitReviewOn)}. Nothing is due, because nothing is logged; learning it logs today is first reviewed then.`);
  print('Restarting the server resets the demo clock (DEPLOYMENT §8): start a fresh demo:server and seed again.');
  return { today, exitReviewOn };
}

// ── demo:run ─────────────────────────────────────────────────────────────────────────────────────

/** Runs the six stage-demo steps (the sixth with a second student: the Day-21 exit), stopping at the first unexpected response. */
export async function rehearseDemo(options: DemoOptions): Promise<void> {
  const { db, env, print } = options;
  const refusal = demoRefusal(env);
  if (refusal !== null) throw new DemoStepError('Rehearsal', 'a development environment with DEMO_CLOCK=enabled', refusal);
  const reference = options.reference ?? (await loadDemoReference());
  const client = new DemoClient(options.baseUrl);
  print(`MARS stage-demo rehearsal through ${options.baseUrl}`);

  // Step 1 (invariant 1): logging is not evidence, so readiness does not move.
  let step = 'Step 1';
  print('');
  print('Step 1: Log learning. Readiness does not move.');
  const journey = await enrol(client, step, REHEARSAL_SUBJECT, print);
  const before = await dashboard(client, step);
  print(`  Today is ${before.today}, Day ${daysFrom(journey.startedOn, before.today)}. Readiness before logging: ${readinessWords(before.readiness)}.`);
  await logDemoChapters(client, step, reference, print);
  const logged = await dashboard(client, step);
  check(step, JSON.stringify(logged.readiness) === JSON.stringify(before.readiness), 'the same readiness before and after logging', { before: before.readiness, after: logged.readiness });
  print(`  Readiness after logging: ${readinessWords(logged.readiness)}. Logging is not evidence, so readiness did not move.`);
  print(nextActionLine(logged));

  // Step 2: the first review (SCH-01) on Day 1.
  step = 'Step 2';
  print('');
  print('Step 2: Advance to Day 1 and take the review quiz.');
  check(step, logged.nextReviewOn !== null, 'a first review date after logging', logged.nextReviewOn);
  await advance(client, step, daysFrom(logged.today, logged.nextReviewOn), journey, print, 'to the first review');
  const day1 = await dashboard(client, step);
  print(nextActionLine(day1));
  check(step, day1.nextAction.kind === 'take_primary_quiz', 'next action take_primary_quiz', day1.nextAction);
  const passed = await takePrimaryQuiz(client, step, reference, 'all-correct', print);
  check(step, passed.qualifying && passed.cleared === 'required_assessment', "a qualifying quiz that clears today's required review", { qualifying: passed.qualifying, cleared: passed.cleared });
  print(`  Readiness after the quiz: ${passed.readiness === null || passed.readiness.overall === null ? 'not yet assessed' : `${percent(passed.readiness.overall)} overall`}. Assessment evidence is what moves it.`);
  const afterPass = await dashboard(client, step);
  print(nextActionLine(afterPass));
  check(step, afterPass.nextAction.kind === 'log_learning' && afterPass.debt.outstanding === 0, 'next action log_learning with no backlog', { nextAction: afterPass.nextAction, debt: afterPass.debt });
  check(step, afterPass.nextReviewOn !== null, 'a next review date', afterPass.nextReviewOn);
  print(`  Next review: ${afterPass.nextReviewOn}.`);

  // Step 3: a quiz below the qualifying score clears nothing; at midnight the open review becomes backlog (DEBT-01).
  step = 'Step 3';
  print('');
  print('Step 3: A quiz below the qualifying score, then midnight.');
  const reviewDay = await advance(client, step, daysFrom(afterPass.today, afterPass.nextReviewOn), journey, print, 'to the next review');
  const due = await dashboard(client, step);
  check(step, due.nextAction.kind === 'take_primary_quiz', 'next action take_primary_quiz', due.nextAction);
  const failed = await takePrimaryQuiz(client, step, reference, 'all-wrong', print);
  check(step, !failed.qualifying && failed.cleared === null, 'a non-qualifying quiz that clears nothing', { qualifying: failed.qualifying, cleared: failed.cleared });
  const notCleared = await dashboard(client, step);
  print(nextActionLine(notCleared));
  check(step, notCleared.nextAction.kind === 'required_not_cleared' && notCleared.debt.outstanding === 0, 'next action required_not_cleared with no backlog yet', { nextAction: notCleared.nextAction, debt: notCleared.debt });
  print(`  Backlog before midnight: ${notCleared.debt.outstanding} items.`);
  await advance(client, step, 1, journey, print, 'past midnight');
  const backlog = await dashboard(client, step);
  check(
    step,
    backlog.debt.outstanding === 1 && backlog.debt.items.length === 1 && backlog.debt.items[0].requiredOn === reviewDay,
    `one backlog item for ${reviewDay}`,
    backlog.debt,
  );
  for (const item of backlog.debt.items) print(`  Backlog: the review of ${item.requiredOn} (${item.dueCount} ${item.dueCount === 1 ? 'unit' : 'units'}) is waiting. Logging is ${backlog.debt.locked ? 'paused' : 'still open'}.`);
  print(nextActionLine(backlog));
  // The backlog is never hidden behind "up to date"; today's own review, if any, comes first (DEBT-02, D-26 §2).
  check(step, backlog.nextAction.kind !== 'log_learning', 'a next action other than log_learning while backlog waits', backlog.nextAction);

  // Step 4: the readiness breakdown (RDY-03, Q-36).
  step = 'Step 4';
  print('');
  print('Step 4: Readiness breakdown.');
  check(step, backlog.readiness.status === 'assessed' && backlog.readiness.chapters.length > 0, 'an assessed readiness with chapters', backlog.readiness);
  print(`  Overall readiness: ${percent(backlog.readiness.overall)}.`);
  for (const chapter of backlog.readiness.chapters) {
    if (!chapter.assessed || chapter.components === null) {
      print(`  ${chapter.title}: not yet assessed.`);
      continue;
    }
    print(`  ${chapter.title}: readiness ${percent(chapter.readiness)}, coverage ${percent(chapter.coverage)}${chapter.mainWeakness === null ? '' : `, main weakness: ${chapter.mainWeakness}`}.`);
    print(`    ${componentsLine(chapter.components)}`);
  }

  // Step 5: replay rebuilds the journey from its facts and compares (TECHNICAL_ARCHITECTURE §3.5).
  step = 'Step 5';
  print('');
  print('Step 5: Replay.');
  const report = await verifyJourney(db, journey.id);
  check(step, report.mismatches.length === 0, 'zero mismatches', report.mismatches);
  print(`  Rebuilt the journey from its ${report.events} stored events and compared every derived state: ${report.mismatches.length} mismatches.`);

  // Step 6: the Day-21 exit (EXIT-01, EXIT-02), as seeded for the stage: a second student is driven to the eve of its
  // Day-21 review, then "Next day" and the review. The first student's backlog grows meanwhile; it is not shown again.
  step = 'Step 6';
  print('');
  print(`Step 6: The Day-21 exit. A new student logs only ${reference.unit(EXIT_UNIT).title} and passes every review.`);
  const exitClient = new DemoClient(options.baseUrl);
  const { journey: exitJourney, exitReviewOn } = await driveToExitEve(exitClient, step, REHEARSAL_EXIT_SUBJECT, reference, print);
  print('  "Next day":');
  const exitDay = await advance(exitClient, step, 1, exitJourney, print, 'the stage button');
  check(step, exitDay === exitReviewOn, `today to be the exit review, ${exitReviewOn}`, exitDay);
  const exitDue = await dashboard(exitClient, step);
  check(step, exitDue.nextAction.kind === 'take_primary_quiz', 'next action take_primary_quiz', exitDue.nextAction);
  await takeExitReview(exitClient, db, step, reference, exitJourney, print);
  print('');
  print('Rehearsal complete.');
}
