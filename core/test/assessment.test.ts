/** Assessment scoring tests: CMP-01…05 worked examples, boundaries, invalid inputs and properties. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { scoreAttempt, validateAttemptScore, type AttemptStatus, type ScoredQuestion } from '../src/assessment/assessment.ts';
import { InvalidInputError } from '../src/errors.ts';
import { PARAMETER_SET_V1 as P } from '../src/parameters.ts';
import { PROPERTY_SEED, assertClose } from './support.ts';

/** `earned` per question (null = unanswered), each worth `possible` points. */
function questions(earned: readonly (number | null)[], possible = 1): ScoredQuestion[] {
  return earned.map((e, i) => ({ questionId: `q${i + 1}`, pointsPossible: possible, answer: e === null ? null : { pointsEarned: e } }));
}

describe('CMP-01 score = points earned / points possible (A-02)', () => {
  it('worked example: 13 of 20 one-point questions → 0.65, qualifying', () => {
    const s = scoreAttempt({ status: 'submitted', questions: questions([...Array(13).fill(1), ...Array(7).fill(0)]) }, P);
    assert.equal(s.pointsEarned, 13);
    assert.equal(s.pointsPossible, 20);
    assertClose(s.score, 0.65);
    assert.equal(s.qualifying, true);
  });

  it('weighted and partial-credit points: (2 + 0.5 + 0) / (2 + 1 + 3) = 0.4167', () => {
    const s = scoreAttempt(
      {
        status: 'submitted',
        questions: [
          { questionId: 'a', pointsPossible: 2, answer: { pointsEarned: 2 } },
          { questionId: 'b', pointsPossible: 1, answer: { pointsEarned: 0.5 } },
          { questionId: 'c', pointsPossible: 3, answer: { pointsEarned: 0 } },
        ],
      },
      P,
    );
    assertClose(s.score, 2.5 / 6);
    assert.equal(s.qualifying, true);
  });

  it('unanswered questions of a submitted attempt earn 0 and still count in points possible', () => {
    const s = scoreAttempt({ status: 'submitted', questions: questions([1, 1, null, null, null]) }, P);
    assertClose(s.score, 0.4);
    assert.deepEqual(s.evidenceQuestionIds, ['q1', 'q2']);
  });

  it('negative marking is never applied: earned points below 0 are rejected, not subtracted (A-02)', () => {
    assert.throws(() => scoreAttempt({ status: 'submitted', questions: questions([1, -0.25]) }, P), InvalidInputError);
  });
});

describe('CMP-02/03/04 qualifying at QUALIFYING_SCORE = 35%', () => {
  it('boundary: exactly 7/20 = 0.35 qualifies (≥); 6/20 does not', () => {
    const at = scoreAttempt({ status: 'submitted', questions: questions([...Array(7).fill(1), ...Array(13).fill(0)]) }, P);
    assert.equal(at.score, 0.35);
    assert.equal(at.qualifying, true);
    assert.equal(at.completed, true);
    assert.equal(at.lowScoreRecovery, false);
    const below = scoreAttempt({ status: 'submitted', questions: questions([...Array(6).fill(1), ...Array(14).fill(0)]) }, P);
    assert.equal(below.qualifying, false);
  });

  it('CMP-03: a submitted attempt below 35% is not completed, still yields evidence, and triggers recovery', () => {
    const s = scoreAttempt({ status: 'submitted', questions: questions([1, 0, 0, 0]) }, P);
    assertClose(s.score, 0.25);
    assert.equal(s.qualifying, false);
    assert.equal(s.completed, false);
    assert.equal(s.lowScoreRecovery, true);
    assert.deepEqual(s.evidenceQuestionIds, ['q1', 'q2', 'q3', 'q4']);
  });

  it('CMP-04: the result carries completion only — no mastery or retention field', () => {
    const s = scoreAttempt({ status: 'submitted', questions: questions([1, 1]) }, P);
    assert.deepEqual(Object.keys(s).sort(), ['completed', 'engineVersion', 'evidenceQuestionIds', 'lowScoreRecovery', 'parameterSetVersion', 'pointsEarned', 'pointsPossible', 'qualifying', 'score', 'status']);
  });
});

describe('CMP-05 abandoned attempts (decision E, EXT-04)', () => {
  it('answered responses are evidence; the attempt never qualifies, even at 100% of the answered ones', () => {
    const s = scoreAttempt({ status: 'abandoned', questions: questions([1, 1, 1, null]) }, P);
    assertClose(s.score, 0.75);
    assert.equal(s.qualifying, false);
    assert.equal(s.completed, false);
    assert.equal(s.lowScoreRecovery, false, 'CMP-03 recovery is for submitted attempts');
    assert.deepEqual(s.evidenceQuestionIds, ['q1', 'q2', 'q3']);
  });

  it('an abandoned attempt with no answers produces no evidence', () => {
    const s = scoreAttempt({ status: 'abandoned', questions: questions([null, null]) }, P);
    assert.equal(s.score, 0);
    assert.deepEqual(s.evidenceQuestionIds, []);
  });
});

describe('CMP invalid inputs', () => {
  const cases: readonly [string, () => unknown][] = [
    ['in-progress attempt', () => scoreAttempt({ status: 'in_progress', questions: questions([1]) }, P)],
    ['no questions', () => scoreAttempt({ status: 'submitted', questions: [] }, P)],
    ['duplicate question', () => scoreAttempt({ status: 'submitted', questions: [...questions([1]), ...questions([0])] }, P)],
    ['zero points possible', () => scoreAttempt({ status: 'submitted', questions: questions([0], 0) }, P)],
    ['negative points possible', () => scoreAttempt({ status: 'submitted', questions: questions([0], -1) }, P)],
    ['NaN points possible', () => scoreAttempt({ status: 'submitted', questions: questions([0], Number.NaN) }, P)],
    ['earned above possible', () => scoreAttempt({ status: 'submitted', questions: questions([2]) }, P)],
    ['NaN earned', () => scoreAttempt({ status: 'submitted', questions: questions([Number.NaN]) }, P)],
  ];
  for (const [name, run] of cases) {
    it(`rejects: ${name}`, () => {
      assert.throws(run, InvalidInputError);
    });
  }

  it('qualifying is never set manually: an inconsistent score object is rejected', () => {
    const s = scoreAttempt({ status: 'submitted', questions: questions([0, 0, 0]) }, P);
    assert.throws(() => validateAttemptScore({ ...s, qualifying: true, completed: true }, P), InvalidInputError);
    const abandoned = scoreAttempt({ status: 'abandoned', questions: questions([1]) }, P);
    assert.throws(() => validateAttemptScore({ ...abandoned, qualifying: true, completed: true }, P), InvalidInputError);
    validateAttemptScore(s, P);
  });
});

describe('CMP properties', () => {
  const questionArb = fc.record({
    possible: fc.integer({ min: 1, max: 5 }),
    fraction: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: null }),
  });
  const attemptArb = fc.record({
    status: fc.constantFrom<AttemptStatus>('submitted', 'abandoned'),
    items: fc.array(questionArb, { minLength: 1, maxLength: 25 }),
  });

  it('score ∈ [0,1]; qualifying ⇔ submitted ∧ score ≥ 0.35; evidence = answered questions; deterministic', () => {
    fc.assert(
      fc.property(attemptArb, ({ status, items }) => {
        const qs: ScoredQuestion[] = items.map((it, i) => ({
          questionId: `q${i}`,
          pointsPossible: it.possible,
          answer: it.fraction === null ? null : { pointsEarned: it.fraction * it.possible },
        }));
        const s = scoreAttempt({ status, questions: qs }, P);
        assert.ok(s.score >= 0 && s.score <= 1);
        assert.equal(s.qualifying, status === 'submitted' && s.score >= P.assessment.qualifyingScore);
        assert.equal(s.lowScoreRecovery, status === 'submitted' && s.score < P.assessment.qualifyingScore);
        assert.deepEqual(s.evidenceQuestionIds, qs.filter((q) => q.answer !== null).map((q) => q.questionId));
        assert.deepEqual(scoreAttempt({ status, questions: qs }, P), s);
        validateAttemptScore(s, P);
      }),
      { seed: PROPERTY_SEED, numRuns: 500 },
    );
  });
});
