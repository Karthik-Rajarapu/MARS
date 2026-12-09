/**
 * "Not answered yet" instead of 0% for a readiness component with no evidence (Q-46, extends Q-36; RDY-03, DESIGN §3),
 * on real PostgreSQL with GATE CSE 2027.1, where Algorithms has official PYQs and L3/L4 questions in its bank.
 * A student logs only the asymptotics unit and answers every review correctly: reviews 1 and 2 are L1 and L2 practice
 * questions (no evidence for P or X), review 3 is L3 official PYQs. Display only: the stored snapshot is the core's and
 * still scores the missing evidence as 0 (D-04 §3.2); the view must copy it, never change it. Replay must find no mismatch.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { ChapterComponentsView, QuizResult, QuizView } from '@mars/contracts';
import { ingestFixture, readFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, type TestApp } from './support/harness.ts';
import { DAY0, dashboard, enrol, journeyIdOf, middayOf, setup } from './support/workflow.ts';

const F = await readFixture(fileURLToPath(new URL('../reference/gate-cse/gate-cse-2027.1.json', import.meta.url)));
const UNIT = 'gate-cse-2027.1.lu.alg.asymptotics';
const QUESTIONS = new Map(F.questions.map((q) => [q.id, q]));
const ALG = F.chapters.find((c) => c.title === 'Algorithms')!.id;
const CN = F.chapters.find((c) => c.title === 'Computer Networks')!.id;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

interface Observation {
  readonly level: number;
  readonly shown: ChapterComponentsView;
  readonly readiness: number;
  /** What the core stored for the same chapter (the facts the view copies). */
  readonly stored: { readonly readiness: number; readonly components: ChapterComponentsView };
}

describe('Q-46: a component with no evidence yet is "not answered", not 0%, and readiness is unchanged', () => {
  let t: TestApp;
  let token: string;
  let journeyId: string;
  const seen: Observation[] = [];
  let cnComponents: unknown;

  before(async () => {
    t = await setup();
    assert.equal(await ingestFixture(t.database.handle.db, F), 'loaded');
    token = await enrol(t, 'not-answered-2027');
    journeyId = await journeyIdOf(t, token);
    const logged = await call(t.app, 'POST', '/api/journey/learning-sessions', token, {
      topicIds: F.learningUnits.find((u) => u.id === UNIT)!.topicIds,
      learningUnitIds: [UNIT],
      whatLearned: 'Worked through asymptotic notation and recurrences.',
      source: 'Textbook',
      perceivedDifficulty: 'medium',
      depth: 'working',
    }, { 'idempotency-key': randomUUID() });
    assert.equal(logged.status, 200, JSON.stringify(logged.body));

    for (let i = 0; i < 3; i++) {
      const d = await dashboard(t, token);
      assert.ok(d.nextReviewOn !== null);
      t.clock.set(middayOf(daysBetween(DAY0, d.nextReviewOn)));
      const built = await call(t.app, 'POST', '/api/journey/quizzes', token, { kind: 'primary' });
      assert.equal(built.status, 200, JSON.stringify(built.body));
      const quiz = built.body as QuizView;
      const answers = quiz.questions.map((q) => ({ questionId: q.questionId, selectedOption: QUESTIONS.get(q.questionId)!.answer }));
      const submitted = await call(t.app, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, token, { answers });
      assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
      const level = (submitted.body as QuizResult).units.find((u) => u.learningUnitId === UNIT)!.masteryAfter;

      const after = await dashboard(t, token);
      assert.equal(after.readiness.status, 'assessed');
      const chapter = after.readiness.chapters.find((c: { chapterId: string }) => c.chapterId === ALG);
      cnComponents = after.readiness.chapters.find((c: { chapterId: string }) => c.chapterId === CN)?.components;
      const row = await t.database.handle.db.selectFrom('readiness_snapshot').select('snapshot').where('journey_id', '=', journeyId).orderBy('event_seq', 'desc').limit(1).executeTakeFirstOrThrow();
      const snap = typeof row.snapshot === 'string' ? JSON.parse(row.snapshot) : row.snapshot;
      const storedChapter = snap.chapters.find((c: { chapterId: string }) => c.chapterId === ALG);
      seen.push({ level, shown: chapter.components, readiness: chapter.readiness, stored: { readiness: storedChapter.readiness, components: storedChapter.components } });
    }
  });
  after(async () => t.close());

  it('the bank has PYQs and exam-level questions for the chapter, so this is not the Q-36 case', () => {
    const algTopics = new Set(F.chapters.find((c) => c.id === ALG)!.topics.map((x) => x.id));
    const algUnits = new Set(F.learningUnits.filter((u) => u.topicIds.some((id) => algTopics.has(id))).map((u) => u.id));
    const inAlg = F.questions.filter((q) => q.learningUnitIds.some((id) => algUnits.has(id)));
    assert.ok(inAlg.some((q) => q.officialPyq === true));
    assert.ok(inAlg.some((q) => q.level >= 3));
  });

  it('assessed, with PYQs in the bank but none answered (L1, L2 reviews): P and X are "not_answered", no number (Q-46)', () => {
    assert.deepEqual(seen.map((s) => s.level), [1, 2, 3]);
    for (const s of seen.slice(0, 2)) {
      assert.equal(s.shown.pyq, 'not_answered');
      assert.equal(s.shown.examLevel, 'not_answered');
      assert.equal(typeof s.shown.retention, 'number');
      assert.equal(typeof s.shown.mastery, 'number');
      assert.equal(typeof s.shown.accuracy, 'number');
    }
  });

  it('after the L3 review answered official PYQs: P and X are numbers (Q-46)', () => {
    const s = seen[2]!;
    assert.equal(typeof s.shown.pyq, 'number');
    assert.equal(typeof s.shown.examLevel, 'number');
  });

  it('readiness itself is unchanged: the core still stores 0 for missing evidence, and the view copies every stored value (Q-46, D-04 §3.2)', () => {
    for (const s of seen) {
      assert.equal(s.readiness, s.stored.readiness);
      for (const k of ['retention', 'mastery', 'accuracy'] as const) assert.equal(s.shown[k], s.stored.components[k], k);
    }
    for (const s of seen.slice(0, 2)) assert.deepEqual([s.stored.components.pyq, s.stored.components.examLevel], [0, 0], 'the core scores missing evidence as 0');
    assert.equal(seen[2]!.shown.pyq, seen[2]!.stored.components.pyq);
    assert.equal(seen[2]!.shown.examLevel, seen[2]!.stored.components.examLevel);
  });

  it('a chapter that is not assessed still has no components at all (D-04 §3.5)', () => {
    assert.equal(cnComponents, null);
  });

  it('replay rebuilds the journey with no mismatch', async () => {
    const report = await verifyJourney(t.database.handle.db, journeyId);
    assert.deepEqual(report.mismatches, []);
  });
});
