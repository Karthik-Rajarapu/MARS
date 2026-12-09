/**
 * Chapter readiness as students see it (RDY-03, DESIGN §2, D-04 §3.4/§3.5/§9, Q-36).
 * The pure part tests the presentation rules on hand-built chapters; the end-to-end part runs on real
 * PostgreSQL with the first-release content (D-27: L1–L2 practice only, so P and X are unavailable everywhere).
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { masteryScore, PARAMETER_SET_V2 as P, type ChapterReadiness, type ReadinessComponents, type ReadinessReason, type TopicReadiness } from '@mars/core';
import type { Dashboard, QuizResult } from '@mars/contracts';
import { answeredTopics, chapterComponentsView, visibleReasonCodes } from '../src/services/readiness-view.ts';
import { verifyJourney } from '../src/services/replay.ts';
import type { TestApp } from './support/harness.ts';
import { dashboard, enrol, journeyIdOf, logUnits, middayOf, setup, takeQuiz } from './support/workflow.ts';

const SEARCH = 'lu.alg.binary-search-sorting';
const HASH = 'lu.alg.hashing'; // same topic as SEARCH
const TOPIC = 'gate-cse.alg.searching-sorting-hashing';
const INTERNAL = ['RDY_PYQ_UNAVAILABLE', 'RDY_EXAM_LEVEL_UNAVAILABLE'];

// ── Pure: presentation of a stored chapter ────────────────────────────────────────────────────────

const ANSWERED_ALL = { pyq: new Set(['a', 'b']), examLevel: new Set(['a', 'b']) }; // the student has answered both kinds (Q-46)
const VALUES: ReadinessComponents = { retention: 0.6, mastery: 0.5, pyq: 0.4, examLevel: 0.3, accuracy: 0.7 };
const ALL: ReadinessComponents = { retention: 0.3, mastery: 0.25, pyq: 0.2, examLevel: 0.15, accuracy: 0.1 };
const NO_PYQ: ReadinessComponents = { retention: 0.3, mastery: 0.25, pyq: 0, examLevel: 0.35, accuracy: 0.1 };
const NO_EXAM_LEVEL: ReadinessComponents = { retention: 0.4615, mastery: 0.3846, pyq: 0, examLevel: 0, accuracy: 0.1538 };

function topic(id: string, covered: boolean, componentWeights: ReadinessComponents): TopicReadiness {
  return {
    topicId: id,
    weight: 0.5,
    covered,
    quality: 0,
    components: covered ? VALUES : null,
    componentWeights,
    hasOfficialPyqs: componentWeights.pyq > 0,
    hasExamLevelQuestions: componentWeights.examLevel > 0,
    evidenceLuIds: [],
  };
}

function chapter(topics: readonly TopicReadiness[]): ChapterReadiness {
  const assessed = topics.some((t) => t.covered);
  return {
    chapterId: 'c',
    readiness: 0,
    coverage: assessed ? 0.5 : 0,
    components: assessed ? VALUES : null,
    mainWeaknessTopicId: null,
    assessed,
    topics,
    parameterSetVersion: P.version,
    engineVersion: 'test',
  };
}

describe('chapterComponentsView: components only with evidence, never 0% for missing content (RDY-03, Q-36)', () => {
  it('is null for a chapter that is not assessed (D-04 §3.5)', () => {
    assert.equal(chapterComponentsView(chapter([topic('a', false, ALL)]), ANSWERED_ALL), null);
  });

  it('copies R, M and A, and P and X when the bank has that content (RDY-03)', () => {
    assert.deepEqual(chapterComponentsView(chapter([topic('a', true, ALL)]), ANSWERED_ALL), { retention: 0.6, mastery: 0.5, accuracy: 0.7, pyq: 0.4, examLevel: 0.3 });
  });

  it('gives null P when no covered topic has official PYQs, null P and X when none has exam-level questions (Q-36, D-04 §3.3)', () => {
    const noPyq = chapterComponentsView(chapter([topic('a', true, NO_PYQ)]), ANSWERED_ALL)!;
    assert.equal(noPyq.pyq, null);
    assert.equal(noPyq.examLevel, 0.3);
    const noExam = chapterComponentsView(chapter([topic('a', true, NO_EXAM_LEVEL)]), ANSWERED_ALL)!;
    assert.deepEqual([noExam.pyq, noExam.examLevel], [null, null]);
  });

  it('keeps a number when at least one covered topic has the content (the mixed case is Q-37, still open)', () => {
    assert.equal(chapterComponentsView(chapter([topic('a', true, ALL), topic('b', true, NO_EXAM_LEVEL)]), ANSWERED_ALL)!.pyq, 0.4);
  });

  it('judges availability on covered topics only: an uncovered topic with PYQs does not make P a number (Q-36)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, NO_EXAM_LEVEL), topic('b', false, ALL)]), ANSWERED_ALL)!;
    assert.deepEqual([view.pyq, view.examLevel], [null, null]);
  });
});

describe('chapterComponentsView: "not answered yet" is distinct from "no content" and never a number (Q-46, Q-36)', () => {
  const NOTHING = answeredTopics([]);
  const fact = (source: 'official_pyq' | 'trusted' | 'practice', level: number, topicIds: string[] = ['a'], answered = true) => ({ answered, source, level, topicIds });

  it('PYQs and exam-level questions exist but none is answered: both are "not_answered" (Q-46)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, ALL)]), NOTHING)!;
    assert.deepEqual([view.pyq, view.examLevel], ['not_answered', 'not_answered']);
    assert.deepEqual([view.retention, view.mastery, view.accuracy], [0.6, 0.5, 0.7], 'other components are untouched');
  });

  it('a practice answer at L1/L2 is not evidence for P or X (Q-46)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, ALL)]), answeredTopics([fact('practice', 1), fact('practice', 2), fact('trusted', 2)]))!;
    assert.deepEqual([view.pyq, view.examLevel], ['not_answered', 'not_answered']);
  });

  it('one answered official PYQ gives P its value; X too when it is L3+ (Q-46)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, ALL)]), answeredTopics([fact('official_pyq', 3)]))!;
    assert.deepEqual([view.pyq, view.examLevel], [0.4, 0.3]);
  });

  it('an answered exam-equivalent L3 question gives X a value while P stays "not_answered" (Q-46)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, ALL)]), answeredTopics([fact('trusted', 3)]))!;
    assert.deepEqual([view.pyq, view.examLevel], ['not_answered', 0.3]);
  });

  it('a skipped (unanswered) PYQ is not an answer (Q-46)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, ALL)]), answeredTopics([fact('official_pyq', 3, ['a'], false)]))!;
    assert.deepEqual([view.pyq, view.examLevel], ['not_answered', 'not_answered']);
  });

  it('answers in another topic do not count for this chapter (Q-46)', () => {
    const view = chapterComponentsView(chapter([topic('a', true, ALL)]), answeredTopics([fact('official_pyq', 3, ['elsewhere'])]))!;
    assert.deepEqual([view.pyq, view.examLevel], ['not_answered', 'not_answered']);
  });

  it('no content stays null (Q-36), even though nothing is answered', () => {
    const view = chapterComponentsView(chapter([topic('a', true, NO_EXAM_LEVEL)]), NOTHING)!;
    assert.deepEqual([view.pyq, view.examLevel], [null, null]);
  });
});

describe('visibleReasonCodes: internal reason codes never reach a client (D-04 §9)', () => {
  it('drops RDY_PYQ_UNAVAILABLE and RDY_EXAM_LEVEL_UNAVAILABLE and keeps the rest in order', () => {
    const reasons: ReadinessReason[] = ['RDY_UPDATED_FROM_QUIZ', 'RDY_EXAM_LEVEL_UNAVAILABLE', 'RDY_MAIN_WEAKNESS', 'RDY_PYQ_UNAVAILABLE'].map((code) => ({
      code: code as ReadinessReason['code'],
      subject: null,
      values: {},
    }));
    assert.deepEqual(visibleReasonCodes(reasons), ['RDY_UPDATED_FROM_QUIZ', 'RDY_MAIN_WEAKNESS']);
  });
});

// ── End to end on real PostgreSQL ─────────────────────────────────────────────────────────────────

describe('dashboard chapter readiness with the first-release content (RDY-03, DESIGN §2, Q-36)', () => {
  let t: TestApp;
  let token: string;
  let result: QuizResult;
  let d: Dashboard;

  before(async () => {
    t = await setup();
    token = await enrol(t, 'meera');
    // Day 0: one Algorithms unit. Day 1: log a second unit of the same topic, which is not due today (Q-33),
    // so the core receives it as mapped to the topic but with no evidence; then take the primary quiz.
    assert.equal((await logUnits(t, token, [SEARCH])).status, 200);
    t.clock.set(middayOf(1));
    assert.equal((await logUnits(t, token, [HASH])).status, 200);
    ({ result } = await takeQuiz(t, token, 'primary', 'correct'));
    d = await dashboard(t, token);
  });
  after(async () => t.close());

  const chapterOf = (id: string) => {
    assert.equal(d.readiness.status, 'assessed');
    const c = d.readiness.status === 'assessed' ? d.readiness.chapters.find((x) => x.chapterId === id) : undefined;
    assert.ok(c !== undefined, id);
    return c;
  };

  it('an unassessed chapter is assessed: false with components: null (RDY-03, D-04 §3.5)', () => {
    const cn = chapterOf('gate-cse.cn');
    assert.equal(cn.assessed, false);
    assert.equal(cn.components, null);
  });

  it('an assessed chapter has numeric retention, mastery and accuracy, and null PYQ and exam-level (RDY-03, Q-36)', () => {
    const alg = chapterOf('gate-cse.alg');
    assert.equal(alg.assessed, true);
    assert.ok(alg.components !== null);
    for (const k of ['retention', 'mastery', 'accuracy'] as const) assert.equal(typeof alg.components[k], 'number', k);
    assert.equal(alg.components.pyq, null);
    assert.equal(alg.components.examLevel, null);
  });

  it('an unanswered unit in an assessed topic is excluded, not counted as 0: R, M and A come from the answered unit only (RDY-03, D-04 §3.2/§3.4)', async () => {
    const journeyId = await journeyIdOf(t, token);
    const db = t.database.handle.db;
    const rows = await db.selectFrom('lu_state').select(['learning_unit_id', 'state']).where('journey_id', '=', journeyId).execute();
    const state = new Map(rows.map((r) => [r.learning_unit_id, r.state as { retention: { demonstratedRetention: number | null; cumulativeWeight: number; cumulativeCorrectWeight: number }; mastery: { level: 0 | 1 | 2 | 3 | 4 } }]));
    const search = state.get(SEARCH)!;
    const hash = state.get(HASH)!;
    assert.equal(hash.retention.cumulativeWeight, 0, 'the second unit is mapped and present but has no evidence');
    assert.equal(hash.retention.demonstratedRetention, null);
    assert.ok(result.questions.length > 0 && result.questions.every((q) => q.correct));

    // Only TOPIC is covered, so the chapter means equal that topic's values, which come from SEARCH alone.
    const n = P.readiness.fullEvidence;
    const expected = {
      retention: search.retention.demonstratedRetention! * Math.min(1, search.retention.cumulativeCorrectWeight / n),
      mastery: masteryScore(search.mastery.level, 2).score, // first-release content: highest available level L2 (D-27)
      accuracy: result.questions.length / Math.max(result.questions.length, n),
    };
    const alg = chapterOf('gate-cse.alg').components!;
    for (const k of ['retention', 'mastery', 'accuracy'] as const) {
      assert.ok(expected[k] > 0, `${k} has evidence`);
      assert.ok(Math.abs(alg[k] - expected[k]) < 1e-12, `${k}: ${alg[k]} = ${expected[k]} (from ${SEARCH} only)`);
    }
    assert.ok(Math.abs(alg.retention - expected.retention / 2) > 1e-6, 'not halved by an unanswered unit');

    const snapshot = (await db.selectFrom('readiness_snapshot').select('snapshot').where('journey_id', '=', journeyId).executeTakeFirstOrThrow()).snapshot as {
      chapters: { chapterId: string; topics: { topicId: string; covered: boolean; evidenceLuIds: string[] }[] }[];
    };
    const topics = snapshot.chapters.find((c) => c.chapterId === 'gate-cse.alg')!.topics;
    assert.deepEqual(topics.filter((x) => x.covered).map((x) => x.topicId), [TOPIC]);
    assert.deepEqual(topics.find((x) => x.topicId === TOPIC)!.evidenceLuIds, [SEARCH]);
  });

  it('internal reason codes appear in neither the dashboard nor the quiz result (D-04 §9)', async () => {
    assert.ok(result.readiness !== null);
    assert.ok(d.readiness.status === 'assessed');
    for (const code of INTERNAL) {
      assert.ok(!result.readiness.reasons.includes(code), `quiz result: ${code}`);
      assert.ok(!d.readiness.reasons.includes(code), `dashboard: ${code}`);
    }
    // Non-vacuity: the stored snapshot does carry them; only the client view filters them.
    const stored = (await t.database.handle.db.selectFrom('readiness_snapshot').select('snapshot').where('journey_id', '=', await journeyIdOf(t, token)).executeTakeFirstOrThrow())
      .snapshot as { reasons: { code: string }[] };
    assert.ok(stored.reasons.some((r) => r.code === 'RDY_EXAM_LEVEL_UNAVAILABLE'));
  });

  it('replaying the facts reproduces every stored derived value (TECHNICAL_ARCHITECTURE §3.5)', async () => {
    const report = await verifyJourney(t.database.handle.db, await journeyIdOf(t, token));
    assert.deepEqual(report.mismatches, []);
  });
});
