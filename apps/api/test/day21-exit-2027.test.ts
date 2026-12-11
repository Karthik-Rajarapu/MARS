/**
 * The Day-21 exit on real content (EXIT-01, Q-43, Q-45, D-26), on real PostgreSQL. A student on GATE CSE 2027.1 logs
 * only the asymptotics unit on Day 0, then follows the dashboard's own next review date each time (no date is assumed)
 * and answers every question with its key. The unit must climb one level per review, L1 to L4, and exit on the
 * Day-21 review with practice questions at L1/L2 and official PYQs at L3/L4. Replay must find no mismatch.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { QuizResult, QuizView } from '@mars/contracts';
import { ingestFixture, readFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, type TestApp } from './support/harness.ts';
import { DAY0, dashboard, enrol, FIXTURE as DEV, journeyIdOf, middayOf, setup } from './support/workflow.ts';

const F = await readFixture(fileURLToPath(new URL('../reference/gate-cse/gate-cse-2027.1.json', import.meta.url)));
const UNIT = 'gate-cse-2027.1.lu.alg.asymptotics';
const QUESTIONS = new Map(F.questions.map((q) => [q.id, q]));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

interface Review {
  readonly on: string;
  readonly day: number;
  readonly questions: readonly { id: string; level: number; officialPyq: boolean }[];
  readonly estimatedSeconds: number;
  readonly masteryAfter: number;
  readonly exited: boolean;
  readonly nextDueOn: string | null;
}

describe('EXIT-01 on GATE CSE 2027.1: asymptotics logged alone, every answer correct', () => {
  let t: TestApp;
  let token: string;
  let startedOn: string;
  const reviews: Review[] = [];
  let lastQuizId = '';

  before(async () => {
    t = await setup();
    assert.equal(await ingestFixture(t.database.handle.db, F), 'loaded'); // the last version ingested is active (SYL-04)
    assert.ok(DEV.syllabusVersion.id !== F.syllabusVersion.id);
    token = await enrol(t, 'exit-2027');
    const me = await call(t.app, 'GET', '/api/me', token);
    assert.equal(me.body.journey.syllabusVersionId, F.syllabusVersion.id);
    startedOn = me.body.journey.startedOn;

    const logged = await call(t.app, 'POST', '/api/journey/learning-sessions', token, {
      topicIds: F.learningUnits.find((u) => u.id === UNIT)!.topicIds,
      learningUnitIds: [UNIT],
      whatLearned: 'Worked through asymptotic notation and recurrences.',
      source: 'Textbook',
      perceivedDifficulty: 'medium',
      depth: 'working',
    }, { 'idempotency-key': randomUUID() });
    assert.equal(logged.status, 200, JSON.stringify(logged.body));

    // Follow the dashboard's own next review date until the unit exits (or 6 reviews, far more than the ladder needs).
    for (let i = 0; i < 6; i++) {
      const d = await dashboard(t, token);
      if (d.nextReviewOn === null) break;
      t.clock.set(middayOf(daysBetween(DAY0, d.nextReviewOn)));
      const due = await dashboard(t, token);
      assert.equal(due.today, d.nextReviewOn);
      assert.equal(due.nextAction.kind, 'take_primary_quiz', JSON.stringify(due.nextAction));
      const built = await call(t.app, 'POST', '/api/journey/quizzes', token, { kind: 'primary' });
      assert.equal(built.status, 200, JSON.stringify(built.body));
      const quiz = built.body as QuizView;
      lastQuizId = quiz.quizId;
      const answers = quiz.questions.map((q) => ({ questionId: q.questionId, selectedOption: QUESTIONS.get(q.questionId)!.answer }));
      const submitted = await call(t.app, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, token, { answers });
      assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
      const result = submitted.body as QuizResult;
      const unit = result.units.find((u) => u.learningUnitId === UNIT)!;
      reviews.push({
        on: due.today,
        day: daysBetween(startedOn, due.today),
        questions: quiz.questions.map((q) => ({ id: q.questionId, level: QUESTIONS.get(q.questionId)!.level, officialPyq: QUESTIONS.get(q.questionId)!.officialPyq === true })),
        estimatedSeconds: quiz.estimatedSeconds,
        masteryAfter: unit.masteryAfter,
        exited: unit.exited,
        nextDueOn: unit.nextDueOn,
      });
      if (unit.exited) break;
    }
    // The actual path, for the report.
    for (const r of reviews) {
      const levels = r.questions.map((q) => `L${q.level}${q.officialPyq ? ' PYQ' : ''} ${q.id.slice('gate-cse-2027.1.'.length)}`).join('; ');
      const byLevel = [4, 3, 2, 1].map((l) => [l, r.questions.filter((q) => q.level === l).length]).filter(([, n]) => n! > 0).map(([l, n]) => `${n} × L${l}`).join(', ');
      console.log(`# Day ${r.day} (${r.on}): ${r.questions.length} questions (${byLevel}), ${r.estimatedSeconds} s [${levels}] -> L${r.masteryAfter}${r.exited ? ', EXITED' : `, next review ${r.nextDueOn}`}`);
    }
  });
  after(async () => {
    await t.close();
  });

  it('Q-49, Q-50: each quiz fits the 900 s budget and the 16-question cap; the Day-21 quiz is the 5 L4 PYQs, 900 s', () => {
    for (const r of reviews) {
      assert.ok(r.estimatedSeconds <= 900 && r.questions.length <= 16, JSON.stringify(r));
      const seconds = r.questions.reduce((sum, q) => sum + QUESTIONS.get(q.id)!.durationSeconds, 0);
      assert.equal(seconds, r.estimatedSeconds);
    }
    const last = reviews.at(-1)!;
    assert.deepEqual(last.questions.map((q) => q.level), [4, 4, 4, 4, 4]);
    assert.equal(last.estimatedSeconds, 900);
  });

  it('climbs L1, L2, L3, L4 on four reviews, one level per review (Q-45)', () => {
    assert.deepEqual(reviews.map((r) => r.masteryAfter), [1, 2, 3, 4], JSON.stringify(reviews));
  });

  it('each quiz targets the next level (D-26: t = level + 1, nothing above t), with PYQs exactly at L3 and L4', () => {
    reviews.forEach((r, i) => {
      const target = i + 1;
      assert.ok(r.questions.some((q) => q.level === target), `review ${target} asks at L${target}`);
      for (const q of r.questions) {
        assert.ok(q.level <= target, `review ${target}: ${q.id} is L${q.level}, above the target`);
        assert.equal(q.officialPyq, q.level >= 3, `${q.id}: official PYQs exactly at L3/L4`);
      }
    });
  });

  it('exits on the Day-21 review (EXIT-01, Q-43), not before', () => {
    const exitReview = reviews.at(-1)!;
    assert.equal(exitReview.exited, true, JSON.stringify(reviews));
    assert.equal(exitReview.day, 21);
    assert.equal(exitReview.nextDueOn, null);
    assert.ok(reviews.slice(0, -1).every((r) => !r.exited && r.day < 21));
  });

  it('after the exit: the dashboard marks the unit exited, with no next review, and the next action is log_learning (EXIT-02)', async () => {
    const d = await dashboard(t, token);
    const unit = d.units.find((u: { learningUnitId: string }) => u.learningUnitId === UNIT);
    assert.equal(unit.status, 'exited');
    assert.equal(unit.nextDueOn, null);
    assert.equal(d.nextReviewOn, null);
    assert.equal(d.nextAction.kind, 'log_learning');
    // The stored result still says so when read back (GET), as the result page reads it.
    const results = await call(t.app, 'GET', `/api/journey/quizzes/${lastQuizId}/result`, token);
    assert.equal(results.status, 200);
    assert.equal((results.body as QuizResult).units.find((u) => u.learningUnitId === UNIT)!.exited, true);
  });

  it('replay rebuilds the journey with no mismatch', async () => {
    const report = await verifyJourney(t.database.handle.db, await journeyIdOf(t, token));
    assert.deepEqual(report.mismatches, []);
  });
});
