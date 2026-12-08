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
import type { Kysely } from 'kysely';
import type { Database } from '../src/db/schema.ts';
import { GATE_CSE_DEV_FIXTURE, readFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
// The result page's own wording (pure, type-only imports), so the scripts read exactly like the page.
import { correctLine, pointsLine } from '../../web/src/result.ts';

export const DEMO_TIMEZONE = 'Asia/Kolkata';
export const DEMO_EXAM_ID = 'gate-cse';
/** The demo student's exam date: a fixed GATE 2027 date, so the journey looks the same on every run. */
export const DEMO_ATTEMPT_ON = '2027-02-07';
export const SEED_SUBJECT = 'demo';
export const REHEARSAL_SUBJECT = 'demo-rehearsal';
/** The chapters logged on Day 0, in this order: Computer Networks, then Algorithms. */
export const DEMO_CHAPTERS = ['gate-cse.cn', 'gate-cse.alg'] as const;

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

// ── Reference data ──────────────────────────────────────────────────────────────────────────────

export interface DemoReference {
  readonly fixture: ReferenceFixture;
  /** The learning units of each demo chapter, in fixture order. */
  readonly unitsOf: (chapterId: string) => { id: string; title: string; topicIds: readonly string[] }[];
  readonly chapterTitle: (chapterId: string) => string;
  readonly answerKey: ReadonlyMap<string, number>;
  readonly optionCount: ReadonlyMap<string, number>;
}

export async function loadDemoReference(path: string = GATE_CSE_DEV_FIXTURE): Promise<DemoReference> {
  const fixture = await readFixture(path);
  const chapterOfTopic = new Map(fixture.chapters.flatMap((c) => c.topics.map((t) => [t.id, c.id] as const)));
  return {
    fixture,
    unitsOf: (chapterId) => fixture.learningUnits.filter((u) => u.topicIds.some((t) => chapterOfTopic.get(t) === chapterId)),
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
  { key: 'retention', label: 'Retention', missing: null },
  { key: 'mastery', label: 'Mastery', missing: null },
  { key: 'accuracy', label: 'Quiz accuracy', missing: null },
  { key: 'pyq', label: 'PYQ Performance', missing: 'No PYQs yet' },
  { key: 'examLevel', label: 'Exam-level performance', missing: 'No exam-level questions yet' },
] as const;

function componentsLine(components: Record<string, number | null>): string {
  return COMPONENTS.map(({ key, label, missing }) => {
    const value = components[key];
    return value === null || value === undefined ? `${label}: ${missing ?? 'not yet assessed'}` : `${label} ${percent(value)}`;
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

// ── demo:seed ────────────────────────────────────────────────────────────────────────────────────

export interface DemoOptions {
  readonly baseUrl: string;
  readonly db: Kysely<Database>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly print: Print;
  readonly reference?: DemoReference;
}

/** The pattern the seed answers its Day 1 quiz with; the score follows from it and the deterministic selection (qs-1). */
export const SEED_PATTERN: AnswerPattern = 'odd-correct';

/**
 * Seeds one demo student on a fresh database: Day 0 logs for Computer Networks and Algorithms, then the Day 1
 * review quiz answered with SEED_PATTERN. Leaves the server's demo clock on the student's Day 1.
 */
export async function seedDemo(options: DemoOptions): Promise<{ score: number; qualifying: boolean }> {
  const { db, env, print } = options;
  const refusal = demoRefusal(env);
  if (refusal !== null) throw new DemoStepError('Seed', 'a development environment with DEMO_CLOCK=enabled', refusal);
  const students = await studentCount(db);
  if (students > 0) throw new DemoStepError('Seed', 'a fresh database with no students', `Refusing to run: the database already has ${students} ${students === 1 ? 'student' : 'students'}. Seed only a fresh, throwaway database.`);

  const reference = options.reference ?? (await loadDemoReference());
  const client = new DemoClient(options.baseUrl);
  print(`Seeding the stage demo through ${options.baseUrl}`);

  const day0 = 'Seed, Day 0';
  print('Day 0: enrol and log learning.');
  const journey = await enrol(client, day0, SEED_SUBJECT, print);
  await logDemoChapters(client, day0, reference, print);

  const day1 = 'Seed, Day 1';
  print('Day 1: take the review quiz.');
  await advance(client, day1, 1, journey, print, 'to the first review');
  const d = await dashboard(client, day1);
  check(day1, d.nextAction.kind === 'take_primary_quiz', 'next action take_primary_quiz on Day 1', d.nextAction);
  const result = await takePrimaryQuiz(client, day1, reference, SEED_PATTERN, print);
  const after = await dashboard(client, day1);
  print(nextActionLine(after));
  print(`Seeded. Sign in as "${SEED_SUBJECT}". The server's demo clock is on Day 1; restarting the server resets it (DEPLOYMENT §8).`);
  return { score: result.score, qualifying: result.qualifying };
}

// ── demo:run ─────────────────────────────────────────────────────────────────────────────────────

/** Runs the five stage-demo steps with a new student, stopping at the first unexpected response. */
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
  print('');
  print('Rehearsal complete.');
}
