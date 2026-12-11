/** D-26 interim quiz selection (qs-2): ordering, level targeting, unseen-first, time budget, question cap (Q-50), scarcity. Pure tests. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalDate } from '@mars/core';
import type { CatalogQuestion } from '../src/services/catalog.ts';
import { MAX_QUIZ_QUESTIONS, QUIZ_BUDGET_SECONDS, rankCandidates, SELECTION_VERSION, selectQuestions } from '../src/services/selection.ts';

function q(id: string, level: 1 | 2 | 3 | 4, luIds: string[], durationSeconds = 60): CatalogQuestion {
  return { id, stem: id, options: ['a', 'b'], answer: 0, level, source: 'practice', sourceLabel: 'Practice', examEquivalent: false, officialPyq: false, difficulty: null, durationSeconds, points: 1, luIds, topicIds: [] };
}

const d = parseLocalDate;

describe('D-26 interim quiz selection (qs-2)', () => {
  it('targets the next level: at L0 only L1 questions; at L1 the L2 questions come first (MAS-02)', () => {
    const bank = [q('a1', 1, ['A']), q('a2', 2, ['A']), q('a3', 3, ['A'])];
    assert.deepEqual(rankCandidates(bank, 1, new Set()).map((x) => x.id), ['a1']);
    assert.deepEqual(rankCandidates(bank, 2, new Set()).map((x) => x.id), ['a2', 'a1']);
  });

  it('prefers questions the student has never answered, then question id (A-13)', () => {
    const bank = [q('b', 1, ['A']), q('a', 1, ['A']), q('c', 1, ['A'])];
    assert.deepEqual(rankCandidates(bank, 1, new Set(['a'])).map((x) => x.id), ['b', 'c', 'a']);
  });

  it('orders LUs most overdue first, then by id, and fills in rounds', () => {
    const bank = new Map([
      ['A', [q('a1', 1, ['A']), q('a2', 1, ['A'])]],
      ['B', [q('b1', 1, ['B']), q('b2', 1, ['B'])]],
    ]);
    const units = [
      { luId: 'A', nextDueOn: d('2026-10-05'), masteryLevel: 0 },
      { luId: 'B', nextDueOn: d('2026-10-03'), masteryLevel: 0 },
    ];
    const result = selectQuestions(units, bank, new Set());
    assert.deepEqual(result.questions.map((x) => x.questionId), ['b1', 'a1', 'b2', 'a2']);
    assert.equal(result.estimatedSeconds, 240);
    assert.deepEqual(selectQuestions(units, bank, new Set()), result, 'deterministic');
  });

  it('never exceeds the 15-minute target (TIME-01, TIME-02)', () => {
    const many = Array.from({ length: 30 }, (_, i) => q(`q${String(i).padStart(2, '0')}`, 1, ['A'], 120));
    const result = selectQuestions([{ luId: 'A', nextDueOn: d('2026-10-01'), masteryLevel: 0 }], new Map([['A', many]]), new Set());
    assert.equal(result.questions.length, 7);
    assert.ok(result.estimatedSeconds <= QUIZ_BUDGET_SECONDS);
    assert.ok(QUIZ_BUDGET_SECONDS <= 20 * 60);
  });

  it("Q-50: 11 units due at L0 give at most 16 questions, every unit's first before any unit's second", () => {
    assert.equal(MAX_QUIZ_QUESTIONS, 16);
    assert.equal(SELECTION_VERSION, 'qs-2');
    const ids = 'ABCDEFGHIJK'.split('');
    // 3 L1 questions per unit at the Q-49 L1 duration (20 s): 33 questions, 660 s, so only the cap can stop selection.
    const bank = new Map(ids.map((u) => [u, [1, 2, 3].map((n) => q(`${u.toLowerCase()}${n}`, 1, [u], 20))]));
    const units = ids.map((luId) => ({ luId, nextDueOn: d('2026-10-02'), masteryLevel: 0 }));
    const result = selectQuestions(units, bank, new Set());
    assert.equal(result.questions.length, 16);
    assert.equal(result.estimatedSeconds, 16 * 20);
    // Round 1 gives each of the 11 units its first question, in LU order; round 2 stops after 5 second questions.
    assert.deepEqual(result.questions.slice(0, 11).map((x) => x.luId), ids);
    assert.deepEqual(result.questions.slice(11).map((x) => x.questionId), ['a2', 'b2', 'c2', 'd2', 'e2']);
    assert.equal(new Set(result.questions.map((x) => x.luId)).size, 11, 'spread across every due unit');
  });

  it('Q-50: whichever limit comes first, the budget or the cap', () => {
    const units = [{ luId: 'A', nextDueOn: d('2026-10-01'), masteryLevel: 0 }];
    const short = Array.from({ length: 30 }, (_, i) => q(`s${String(i).padStart(2, '0')}`, 1, ['A'], 20));
    assert.equal(selectQuestions(units, new Map([['A', short]]), new Set()).questions.length, 16, 'the cap first (16 × 20 s = 320 s)');
    const long = Array.from({ length: 30 }, (_, i) => q(`l${String(i).padStart(2, '0')}`, 4, ['A'], 180));
    const r = selectQuestions([{ ...units[0]!, masteryLevel: 3 }], new Map([['A', long]]), new Set());
    assert.equal(r.questions.length, 5, 'the budget first (5 × 180 s = 900 s)');
    assert.equal(r.estimatedSeconds, 900);
  });

  it('counts a question shared by two LUs once', () => {
    const shared = q('s', 1, ['A', 'B']);
    const result = selectQuestions(
      [
        { luId: 'A', nextDueOn: d('2026-10-01'), masteryLevel: 0 },
        { luId: 'B', nextDueOn: d('2026-10-01'), masteryLevel: 0 },
      ],
      new Map([
        ['A', [shared]],
        ['B', [shared, q('b1', 1, ['B'])]],
      ]),
      new Set(),
    );
    assert.deepEqual(result.questions.map((x) => x.questionId), ['s', 'b1']);
  });

  it('builds a smaller quiz under scarcity and an empty one when there are no questions (QS-04)', () => {
    const units = [{ luId: 'A', nextDueOn: d('2026-10-01'), masteryLevel: 0 }];
    assert.equal(selectQuestions(units, new Map([['A', [q('a1', 1, ['A'])]]]), new Set()).questions.length, 1);
    assert.equal(selectQuestions(units, new Map(), new Set()).questions.length, 0);
  });
});
