/** D-26 interim quiz selection (qs-1): ordering, level targeting, unseen-first, time budget, scarcity. Pure tests. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalDate } from '@mars/core';
import type { CatalogQuestion } from '../src/services/catalog.ts';
import { QUIZ_BUDGET_SECONDS, rankCandidates, selectQuestions } from '../src/services/selection.ts';

function q(id: string, level: 1 | 2 | 3 | 4, luIds: string[], durationSeconds = 60): CatalogQuestion {
  return { id, stem: id, options: ['a', 'b'], answer: 0, level, source: 'practice', sourceLabel: 'Practice', examEquivalent: false, officialPyq: false, difficulty: null, durationSeconds, points: 1, luIds, topicIds: [] };
}

const d = parseLocalDate;

describe('D-26 interim quiz selection (qs-1)', () => {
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
