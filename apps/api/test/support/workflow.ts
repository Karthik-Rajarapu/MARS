/** Helpers for workflow tests: a migrated database with the GATE CSE fixture, enrolled students, quizzes. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { QuizResult, QuizView } from '@mars/contracts';
import type { AppDeps } from '../../src/app.ts';
import { GATE_CSE_DEV_FIXTURE, ingestFixture, readFixture } from '../../src/reference/ingest.ts';
import { call, createTestApp, TestClock, type TestApp, type TestDatabase } from './harness.ts';

export const FIXTURE = await readFixture(GATE_CSE_DEV_FIXTURE);
export const ANSWER = new Map(FIXTURE.questions.map((q) => [q.id, q.answer]));
export const OPTIONS = new Map(FIXTURE.questions.map((q) => [q.id, q.options.length]));
export const QUESTION_UNITS = new Map(FIXTURE.questions.map((q) => [q.id, q.learningUnitIds]));
export const TOPICS_OF = new Map(FIXTURE.learningUnits.map((u) => [u.id, u.topicIds]));

/** Students live in India Standard Time (UTC+05:30); 09:00Z is 14:30 local. */
export const TZ = 'Asia/Kolkata';
export const DAY0 = '2026-10-01';
export const EXAM_ON = '2027-02-07';

/** UTC instant at local 14:30 on DAY0 + n. */
export function middayOf(dayOffset: number): string {
  return new Date(Date.parse('2026-10-01T09:00:00Z') + dayOffset * 86_400_000).toISOString();
}

export async function setup(options: { database?: TestDatabase; deps?: Partial<AppDeps>; clock?: TestClock; env?: Readonly<Record<string, string>> } = {}): Promise<TestApp> {
  const t = await createTestApp({ clock: options.clock ?? new TestClock(middayOf(0)), ...(options.database ? { database: options.database } : {}), ...(options.deps ? { deps: options.deps } : {}), ...(options.env ? { env: options.env } : {}) });
  if (options.database === undefined) await ingestFixture(t.database.handle.db, FIXTURE);
  return t;
}

export async function enrol(t: TestApp, name: string): Promise<string> {
  const token = await t.token(`dev|${name}`);
  assert.equal((await call(t.app, 'POST', '/api/me', token, { timezone: TZ })).status, 200);
  const journey = await call(t.app, 'POST', '/api/journeys', token, { examId: 'gate-cse', attemptOn: EXAM_ON });
  assert.equal(journey.status, 200, JSON.stringify(journey.body));
  return token;
}

export function logBody(luIds: readonly string[]) {
  return {
    topicIds: [...new Set(luIds.flatMap((u) => TOPICS_OF.get(u) ?? []))],
    learningUnitIds: [...luIds],
    whatLearned: 'Worked through the textbook chapter and solved the exercises.',
    source: 'Textbook',
    perceivedDifficulty: 'medium',
    depth: 'working',
  };
}

export async function logUnits(t: TestApp, token: string, luIds: readonly string[], key: string = randomUUID()) {
  return call(t.app, 'POST', '/api/journey/learning-sessions', token, logBody(luIds), { 'idempotency-key': key });
}

export async function buildQuiz(t: TestApp, token: string, kind: 'primary' | 'debt_clearing') {
  return call(t.app, 'POST', '/api/journey/quizzes', token, { kind });
}

export type AnswerMode = 'correct' | 'wrong' | 'blank' | ((questionId: string, index: number) => 'correct' | 'wrong' | 'blank');

export function answersFor(quiz: QuizView, mode: AnswerMode) {
  return {
    answers: quiz.questions.map((q, i) => {
      const m = typeof mode === 'function' ? mode(q.questionId, i) : mode;
      const key = ANSWER.get(q.questionId)!;
      return { questionId: q.questionId, selectedOption: m === 'blank' ? null : m === 'correct' ? key : (key + 1) % OPTIONS.get(q.questionId)! };
    }),
  };
}

export async function submit(t: TestApp, token: string, quiz: QuizView, mode: AnswerMode) {
  return call(t.app, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, token, answersFor(quiz, mode));
}

/** Builds and submits a quiz in one step; asserts both succeed. */
export async function takeQuiz(t: TestApp, token: string, kind: 'primary' | 'debt_clearing', mode: AnswerMode): Promise<{ quiz: QuizView; result: QuizResult }> {
  const built = await buildQuiz(t, token, kind);
  assert.equal(built.status, 200, JSON.stringify(built.body));
  const submitted = await submit(t, token, built.body as QuizView, mode);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
  return { quiz: built.body as QuizView, result: submitted.body as QuizResult };
}

export async function dashboard(t: TestApp, token: string) {
  const r = await call(t.app, 'GET', '/api/journey/dashboard', token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

export async function journeyIdOf(t: TestApp, token: string): Promise<string> {
  const me = await call(t.app, 'GET', '/api/me', token);
  return me.body.journey.id as string;
}
