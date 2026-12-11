/**
 * D-26 interim quiz selection (qs-3): ordering, level targeting, unseen-first, time budget, question cap (Q-50),
 * "enough to advance, or carry forward" (Q-51), scarcity. Pure tests.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalDate } from '@mars/core';
import type { CatalogQuestion } from '../src/services/catalog.ts';
import { MAX_QUIZ_QUESTIONS, QUIZ_BUDGET_SECONDS, rankCandidates, SELECTION_VERSION, selectQuestions } from '../src/services/selection.ts';

function q(id: string, level: 1 | 2 | 3 | 4, luIds: string[], durationSeconds = 60): CatalogQuestion {
  return { id, stem: id, options: ['a', 'b'], answer: 0, level, source: 'practice', sourceLabel: 'Practice', examEquivalent: false, officialPyq: false, difficulty: null, durationSeconds, points: 1, luIds, topicIds: [] };
}

const d = parseLocalDate;
/** Every unit's cycle starts here unless a test says otherwise; Day 21 is 2026-10-22. */
const ANCHOR = d('2026-10-01');
const TODAY = d('2026-10-10');
const unit = (luId: string, nextDueOn: string, masteryLevel: number, anchorOn = ANCHOR) => ({ luId, nextDueOn: d(nextDueOn), masteryLevel, anchorOn });
const countBy = (xs: readonly { luId: string }[]) => xs.reduce((m, x) => m.set(x.luId, (m.get(x.luId) ?? 0) + 1), new Map<string, number>());

describe('D-26 interim quiz selection (qs-3)', () => {
  it('targets the next level: at L0 only L1 questions; at L1 the L2 questions come first (MAS-02)', () => {
    const bank = [q('a1', 1, ['A']), q('a2', 2, ['A']), q('a3', 3, ['A'])];
    assert.deepEqual(rankCandidates(bank, 1, new Set()).map((x) => x.id), ['a1']);
    assert.deepEqual(rankCandidates(bank, 2, new Set()).map((x) => x.id), ['a2', 'a1']);
  });

  it('prefers questions the student has never answered, then question id (A-13)', () => {
    const bank = [q('b', 1, ['A']), q('a', 1, ['A']), q('c', 1, ['A'])];
    assert.deepEqual(rankCandidates(bank, 1, new Set(['a'])).map((x) => x.id), ['b', 'c', 'a']);
  });

  it('Q-51: orders LUs most overdue first, then by id, and gives each its whole block', () => {
    assert.equal(SELECTION_VERSION, 'qs-3');
    const bank = new Map([
      ['A', [q('a1', 1, ['A']), q('a2', 1, ['A'])]],
      ['B', [q('b1', 1, ['B']), q('b2', 1, ['B'])]],
    ]);
    const units = [unit('A', '2026-10-05', 0), unit('B', '2026-10-03', 0)];
    const result = selectQuestions(units, bank, new Set(), TODAY);
    assert.deepEqual(result.questions.map((x) => x.questionId), ['b1', 'b2', 'a1', 'a2']);
    assert.equal(result.estimatedSeconds, 240);
    assert.deepEqual(selectQuestions(units, bank, new Set(), TODAY), result, 'deterministic');
  });

  it('never exceeds the 15-minute target (TIME-01, TIME-02)', () => {
    const many = Array.from({ length: 30 }, (_, i) => q(`q${String(i).padStart(2, '0')}`, 1, ['A'], 120));
    const result = selectQuestions([unit('A', '2026-10-01', 0)], new Map([['A', many]]), new Set(), TODAY);
    assert.equal(result.questions.length, 7);
    assert.ok(result.estimatedSeconds <= QUIZ_BUDGET_SECONDS);
    assert.ok(QUIZ_BUDGET_SECONDS <= 20 * 60);
  });

  it('Q-51 Q-50 DEBT-02: 11 units due at L0 on Day 1: each included unit gets 2 L1 (N_MIN), the rest carry forward', () => {
    assert.equal(MAX_QUIZ_QUESTIONS, 16);
    const ids = 'ABCDEFGHIJK'.split('');
    // 3 L1 questions per unit at the Q-49 L1 duration (20 s): only the 16-question cap can stop selection.
    const bank = new Map(ids.map((u) => [u, [1, 2, 3].map((n) => q(`${u.toLowerCase()}${n}`, 1, [u], 20))]));
    const units = ids.map((luId) => unit(luId, '2026-10-02', 0));
    const result = selectQuestions(units, bank, new Set(), d('2026-10-02'));
    assert.equal(result.questions.length, 16);
    assert.equal(result.estimatedSeconds, 16 * 20);
    const counts = countBy(result.questions);
    assert.deepEqual([...counts.keys()], ids.slice(0, 8), 'the first 8 units in priority order');
    assert.ok([...counts.values()].every((n) => n === 2), 'never a thin slice: every included unit has N_MIN = 2');
    assert.ok(result.questions.every((x) => x.targetLevel === 1));
    for (const carried of ['I', 'J', 'K']) assert.equal(counts.has(carried), false, `${carried} is carried forward`);
  });

  it('Q-50: whichever limit comes first, the budget or the cap', () => {
    const short = Array.from({ length: 30 }, (_, i) => q(`s${String(i).padStart(2, '0')}`, 1, ['A'], 20));
    assert.equal(selectQuestions([unit('A', '2026-10-01', 0)], new Map([['A', short]]), new Set(), TODAY).questions.length, 16, 'the cap first (16 × 20 s = 320 s)');
    const long = Array.from({ length: 30 }, (_, i) => q(`l${String(i).padStart(2, '0')}`, 4, ['A'], 180));
    const r = selectQuestions([unit('A', '2026-10-01', 3)], new Map([['A', long]]), new Set(), TODAY);
    assert.equal(r.questions.length, 5, 'the budget first (5 × 180 s = 900 s)');
    assert.equal(r.estimatedSeconds, 900);
  });

  it('Q-51: two exit reviews on Day 21: one gets its 3 L4 and more, the other is carried; a later smaller block still fits', () => {
    const l4 = (u: string) => [1, 2, 3, 4, 5].map((n) => q(`${u.toLowerCase()}4.${n}`, 4, [u], 180));
    const bank = new Map([
      ['A', l4('A')],
      ['B', l4('B')],
      ['C', [q('c1.1', 1, ['C'], 20), q('c1.2', 1, ['C'], 20)]],
    ]);
    const day21 = d('2026-10-22');
    const units = [unit('C', '2026-10-21', 0, d('2026-10-20')), unit('B', '2026-10-22', 3), unit('A', '2026-10-22', 3)];
    const r = selectQuestions(units, bank, new Set(), day21);
    // A's block (540 s) fits; B's (another 540 s) would make 1080 s, so B is skipped and stays due; C's 40 s still
    // fits. The fill then gives A one more L4 (760 s); a fifth would pass 900 s.
    assert.deepEqual(r.questions.map((x) => x.questionId), ['a4.1', 'a4.2', 'a4.3', 'c1.1', 'c1.2', 'a4.4']);
    assert.equal(r.estimatedSeconds, 760);
    assert.equal(countBy(r.questions).has('B'), false, 'B is carried forward (DEBT-02)');
  });

  it('Q-51: an exit-eligible review (target L4, Day 21 or later) comes before a more overdue unit; before Day 21 it does not', () => {
    const bank = new Map([
      ['E', [1, 2, 3].map((n) => q(`e4.${n}`, 4, ['E'], 180))],
      ['O', [1, 2].map((n) => q(`o1.${n}`, 1, ['O'], 20))],
    ]);
    const units = [unit('E', '2026-10-21', 3), unit('O', '2026-10-15', 0, d('2026-10-14'))];
    const onDay21 = selectQuestions(units, bank, new Set(), d('2026-10-22'), 900, 3);
    assert.deepEqual(onDay21.questions.map((x) => x.luId), ['E', 'E', 'E'], 'Day 21: E first; O no longer fits the 3-question cap');
    const onDay20 = selectQuestions(units, bank, new Set(), d('2026-10-21'), 900, 3);
    assert.deepEqual(onDay20.questions.map((x) => x.luId), ['O', 'O'], 'Day 20: O is more overdue; E\'s block of 3 no longer fits');
  });

  it('Q-51: fewer unseen target-level questions than N_MIN, or none, gives a one-question block', () => {
    // Target L3 (N_MIN 3) with 2 unseen L3: the unit cannot advance today, so its block is 1; the fill may add more.
    const l3 = new Map([['A', [q('a3.1', 3, ['A']), q('a3.2', 3, ['A']), q('a3.3', 3, ['A'])]]]);
    const fewer = selectQuestions([unit('A', '2026-10-05', 2)], l3, new Set(['a3.3']), TODAY, 900, 1);
    assert.deepEqual(fewer.questions.map((x) => x.questionId), ['a3.1']);
    // Target L2 with its only L2 question already answered: a block of 1, the top-ranked candidate (A-13 repeats
    // cannot advance the unit, but it is reviewed, not carried forward without end).
    const seen = new Map([['A', [q('a1', 1, ['A']), q('a2', 2, ['A'])]]]);
    const one = selectQuestions([unit('A', '2026-10-05', 1)], seen, new Set(['a2']), TODAY, 900, 1);
    assert.deepEqual(one.questions.map((x) => x.questionId), ['a2']);
  });

  it('Q-51: a unit with only 2 unseen L4 questions gets 1 question and comes after a unit that can advance', () => {
    // Both at an exit-eligible review on Day 21. S is more overdue and first by id, but holds only 2 L4 (< N_MIN 3), so
    // it cannot advance today: it gets one question, after A's whole block of 3.
    const bank = new Map([
      ['S', [1, 2].map((n) => q(`s4.${n}`, 4, ['S'], 180))],
      ['A', [1, 2, 3].map((n) => q(`a4.${n}`, 4, ['A'], 180))],
    ]);
    const units = [unit('S', '2026-10-20', 3), unit('A', '2026-10-22', 3)];
    const r = selectQuestions(units, bank, new Set(), d('2026-10-22'), 900, 4);
    assert.deepEqual(r.questions.map((x) => x.questionId), ['a4.1', 'a4.2', 'a4.3', 's4.1']);
    assert.equal(r.estimatedSeconds, 720);
    // With room for only 3 questions, A's block takes them and S is carried forward.
    assert.deepEqual(selectQuestions(units, bank, new Set(), d('2026-10-22'), 900, 3).questions.map((x) => x.luId), ['A', 'A', 'A']);
  });

  it('counts a question shared by two LUs once', () => {
    const shared = q('s', 1, ['A', 'B']);
    const result = selectQuestions(
      [unit('A', '2026-10-01', 0), unit('B', '2026-10-01', 0)],
      new Map([
        ['A', [shared]],
        ['B', [shared, q('b1', 1, ['B'])]],
      ]),
      new Set(),
      TODAY,
    );
    // B (2 unseen L1) can advance and goes first with both; A (1 unseen L1) cannot, and its only question is taken (Q-51).
    assert.deepEqual(result.questions.map((x) => `${x.luId}:${x.questionId}`), ['B:b1', 'B:s']);
  });

  it('builds a smaller quiz under scarcity and an empty one when there are no questions (QS-04)', () => {
    const units = [unit('A', '2026-10-01', 0)];
    assert.equal(selectQuestions(units, new Map([['A', [q('a1', 1, ['A'])]]]), new Set(), TODAY).questions.length, 1);
    assert.equal(selectQuestions(units, new Map(), new Set(), TODAY).questions.length, 0);
  });
});
