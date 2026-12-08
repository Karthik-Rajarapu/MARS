/**
 * Per-unit answer counts on the post-quiz result (POST-01 "what was retained"), on real PostgreSQL: counted from the
 * unit links stored with each response (the quiz's own bank version), identical on GET /result and on a retried
 * submission, and unchanged after a new syllabus version is published (SYL-04).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizResult, QuizView } from '@mars/contracts';
import { ingestFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { unitAnswerCounts } from '../src/services/result-counts.ts';
import { call } from './support/harness.ts';
import { answersFor, buildQuiz, enrol, FIXTURE, logUnits, middayOf, QUESTION_UNITS, setup, type AnswerMode } from './support/workflow.ts';

const HASH = 'lu.alg.hashing';
const SEARCH = 'lu.alg.binary-search-sorting';
const TCP = 'lu.cn.tcp';
const ODD_CORRECT: AnswerMode = (_id, i) => (i % 2 === 0 ? 'correct' : 'wrong');

/** A second bank version of the same exam with new ids and every question linked to a different unit. */
function secondVersion(f: ReferenceFixture): ReferenceFixture {
  const v2 = (id: string): string => `v2.${id}`;
  const units = f.learningUnits.map((u) => u.id);
  const rotated = new Map(units.map((id, i) => [id, units[(i + 1) % units.length]!]));
  return {
    ...f,
    syllabusVersion: { ...f.syllabusVersion, id: 'gate-cse-dev-2026.2', label: 'GATE CSE development subset 2026.2' },
    chapters: f.chapters.map((c) => ({ ...c, id: v2(c.id), topics: c.topics.map((t) => ({ ...t, id: v2(t.id) })) })),
    learningUnits: f.learningUnits.map((u) => ({ ...u, id: v2(u.id), topicIds: u.topicIds.map(v2) })),
    questions: f.questions.map((q) => ({ ...q, id: v2(q.id), learningUnitIds: q.learningUnitIds.map((u) => v2(rotated.get(u)!)) })),
  };
}

function expectedCounts(quiz: QuizView, result: QuizResult) {
  const correct = new Map(result.questions.map((q) => [q.questionId, q.correct]));
  return unitAnswerCounts(quiz.questions.map((q) => ({ luIds: QUESTION_UNITS.get(q.questionId)!, correct: correct.get(q.questionId)! })));
}

describe('per-unit answer counts on the quiz result (POST-01)', () => {
  it('counts each question once per linked unit, and a correct answer once', () => {
    const counts = unitAnswerCounts([
      { luIds: ['a'], correct: true },
      { luIds: ['a', 'b'], correct: false },
      { luIds: ['b', 'b'], correct: true },
    ]);
    assert.deepEqual(Object.fromEntries(counts), { a: { questionsAsked: 2, answeredCorrectly: 1 }, b: { questionsAsked: 2, answeredCorrectly: 1 } });
  });

  it('a retried submission and GET /result return identical bodies; a new bank version changes no count, even for a result stored before the counts existed', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'nila');
      assert.equal((await logUnits(t, token, [HASH, SEARCH, TCP])).status, 200);
      t.clock.set(middayOf(1));
      const built = await buildQuiz(t, token, 'primary');
      assert.equal(built.status, 200, JSON.stringify(built.body));
      const quiz = built.body as QuizView;
      const url = `/api/journey/quizzes/${quiz.quizId}`;
      const body = answersFor(quiz, ODD_CORRECT);

      const submitted = await call(t.app, 'POST', `${url}/submission`, token, body);
      assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
      const result = submitted.body as QuizResult;
      const expected = expectedCounts(quiz, result);
      assert.ok(result.units.length > 0);
      for (const u of result.units) {
        assert.deepEqual({ questionsAsked: u.questionsAsked, answeredCorrectly: u.answeredCorrectly }, expected.get(u.learningUnitId), u.learningUnitId);
      }
      assert.ok(result.units.some((u) => u.answeredCorrectly > 0) && result.units.some((u) => u.answeredCorrectly < u.questionsAsked), 'the pattern gives mixed counts');

      // Idempotent retry and GET /result: the same body, new fields included (D-09 §3.4).
      const retried = await call(t.app, 'POST', `${url}/submission`, token, body);
      assert.equal(retried.status, 200);
      assert.deepEqual(retried.body, submitted.body);
      const read = await call(t.app, 'GET', `${url}/result`, token);
      assert.equal(read.status, 200);
      assert.deepEqual(read.body, submitted.body);

      // A second bank version is published (SYL-04): every question now links to another unit.
      assert.equal(await ingestFixture(t.database.handle.db, secondVersion(FIXTURE)), 'loaded');
      assert.deepEqual((await call(t.app, 'GET', `${url}/result`, token)).body, submitted.body);

      // A result stored before the counts existed is completed from its own stored responses, not the new bank. To make
      // such a row, this throwaway test database lifts the append-only guard (A-08) for one statement in one transaction.
      const client = await t.database.handle.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('ALTER TABLE quiz_submission DISABLE TRIGGER quiz_submission_append_only');
        await client.query(
          `UPDATE quiz_submission SET result = jsonb_set(result, '{units}', (SELECT jsonb_agg(u - 'questionsAsked' - 'answeredCorrectly') FROM jsonb_array_elements(result->'units') u)) WHERE quiz_id = $1`,
          [quiz.quizId],
        );
        await client.query('ALTER TABLE quiz_submission ENABLE TRIGGER quiz_submission_append_only');
        await client.query('COMMIT');
      } finally {
        client.release();
      }
      const legacy = await t.database.handle.pool.query<{ result: QuizResult }>('SELECT result FROM quiz_submission WHERE quiz_id = $1', [quiz.quizId]);
      assert.ok(legacy.rows[0]!.result.units.every((u) => !('questionsAsked' in u) && !('answeredCorrectly' in u)));
      const legacyRead = await call(t.app, 'GET', `${url}/result`, token);
      assert.equal(legacyRead.status, 200);
      assert.deepEqual(legacyRead.body, submitted.body);
      const legacyRetry = await call(t.app, 'POST', `${url}/submission`, token, body);
      assert.equal(legacyRetry.status, 200);
      assert.deepEqual(legacyRetry.body, legacyRead.body);
    } finally {
      await t.close();
    }
  });
});
