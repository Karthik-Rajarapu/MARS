/** Post-quiz result wording (POST-01, POST-02, DASH-01): every result state, counts and the points rule. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { QuizResult, QuizView } from '@mars/contracts';
import {
  answeredCorrectlyLine,
  backlogLine,
  correctLine,
  exitedLines,
  nextReviewOn,
  NO_EFFECT_COPY,
  NOTHING_CLEARED,
  pointsLine,
  QUALIFYING_NOTE,
  quizLabel,
  readinessTile,
  resultHeadline,
  scoreHint,
  statusCopy,
  unitCountCell,
} from './result.ts';

const status = (cleared: QuizResult['cleared'], debtNoEffect: string | null, lockReleased = false) => statusCopy({ cleared, debtNoEffect, lockReleased });
const question = (correct: boolean) => ({ questionId: 'q', answered: true, correct, correctOption: 0 });
const quizOf = (pairs: readonly (readonly [level: number, points: number])[]): Pick<QuizView, 'questions'> => ({
  questions: pairs.map(([level, points], i) => ({ questionId: `q${i}`, stem: '', options: [], level, points, sourceLabel: '', reason: '' })),
});
const unit = (title: string, answeredCorrectly: number, questionsAsked: number) => ({ title, answeredCorrectly, questionsAsked }) as QuizResult['units'][number];

describe('result status copy (DEBT-03, DEBT-05, CMP-03)', () => {
  it('a cleared required review or backlog item says Completed, and the unlock when it happened', () => {
    assert.deepEqual(status('required_assessment', null), { tone: 'ok', text: "Completed. Today's review is done." });
    assert.deepEqual(status('debt_item', null), { tone: 'ok', text: 'Completed. One backlog quiz cleared.' });
    assert.equal(status('debt_item', null, true).text, 'Completed. One backlog quiz cleared. Learning logs are unlocked.');
    assert.equal(status('required_assessment', null, true).text, "Completed. Today's review is done. Learning logs are unlocked.");
  });

  it("when nothing was cleared, the server's reason in words, never Completed", () => {
    for (const reason of ['not_qualifying', 'already_resolved', 'target_not_outstanding', 'no_target', 'not_unlock_capable', 'gdl']) {
      const copy = status(null, reason);
      assert.deepEqual(copy, NO_EFFECT_COPY[reason]);
      assert.doesNotMatch(copy.text, /Completed/);
      assert.match(copy.text, /evidence/);
    }
    assert.equal(status(null, 'not_qualifying').tone, 'warn');
    assert.match(status(null, 'not_qualifying').text, /below the qualifying score/);
    assert.match(status(null, 'already_resolved').text, /already cleared by an earlier quiz/);
    assert.match(status(null, 'no_target').text, /cleared nothing/);
  });

  it('an unknown or missing reason falls back to plain words', () => {
    assert.deepEqual(status(null, 'something_new'), NOTHING_CLEARED);
    assert.deepEqual(status(null, null), NOTHING_CLEARED);
  });

  it('no threshold in the copy: the qualifying note names no number', () => {
    assert.equal(QUALIFYING_NOTE, 'A qualifying score marks a quiz as completed; it is not a mastery score.');
    for (const copy of [...Object.values(NO_EFFECT_COPY), NOTHING_CLEARED]) assert.doesNotMatch(copy.text, /\d/);
  });
});

describe('correct answers and points (POST-01)', () => {
  it('"X of Y correct" counts questions, not points: an 11-question quiz worth 15 points', () => {
    const result = { questions: Array.from({ length: 11 }, () => question(false)), pointsEarned: 0, pointsPossible: 15 };
    assert.equal(correctLine(result), '0 of 11 correct');
    const quiz = quizOf([...Array.from({ length: 7 }, () => [1, 1] as const), ...Array.from({ length: 4 }, () => [2, 2] as const)]);
    assert.equal(pointsLine(result, quiz), '0 of 15 points. Points weight harder questions: level 1 = 1 point, level 2 = 2 points.');
  });

  it('no points line when every question is worth 1 point', () => {
    const result = { questions: [question(true), question(false), question(true)], pointsEarned: 2, pointsPossible: 3 };
    assert.equal(correctLine(result), '2 of 3 correct');
    assert.equal(pointsLine(result, quizOf([[1, 1], [2, 1], [1, 1]])), null);
  });

  it('the points line names only the weights the quiz has', () => {
    assert.equal(pointsLine({ pointsEarned: 4, pointsPossible: 4 }, quizOf([[2, 2], [2, 2]])), '4 of 4 points. Points weight harder questions: level 2 = 2 points.');
  });
});

describe('what was answered correctly (POST-01)', () => {
  it("lists units by the server's counts, with no retention cut-off", () => {
    assert.equal(answeredCorrectlyLine([unit('Hashing', 2, 2), unit('TCP', 0, 1), unit('Greedy', 1, 2)]), 'By unit: Hashing 2 of 2 correct, Greedy 1 of 2 correct.');
    assert.equal(answeredCorrectlyLine([unit('TCP', 0, 1)]), 'No question in this quiz was answered correctly this time.');
    assert.equal(unitCountCell(unit('TCP', 0, 1)), '0 of 1');
  });

  it('the backlog line only when backlog remains', () => {
    assert.equal(backlogLine({ debtOutstanding: 0, locked: false }), null);
    assert.equal(backlogLine({ debtOutstanding: 1, locked: false }), '1 backlog quiz left.');
    assert.equal(backlogLine({ debtOutstanding: 3, locked: true }), '3 backlog quizzes left; logging stays paused until a qualifying quiz.');
  });
});

describe('exit celebration (EXIT-02, USER_FLOWS F11)', () => {
  it('names each unit that exited on this quiz, and nothing else', () => {
    const units = [
      { title: 'Asymptotic analysis', exited: true },
      { title: 'Hashing', exited: false },
    ];
    assert.deepEqual(exitedLines(units), ["Retention locked in for Asymptotic analysis: you've proven it at exam level. MARS won't quiz you on it again."]);
    assert.deepEqual(exitedLines([{ title: 'Hashing', exited: false }]), []);
  });
});

describe('result headline, label and tiles (POST-01, POST-02, EXIT-02)', () => {
  type U = QuizResult['units'][number];
  const u = (exited: boolean, nextDueOn: string | null = null) => ({ title: 'T', exited, nextDueOn }) as U;
  const head = (cleared: QuizResult['cleared'], debtNoEffect: string | null, units: U[] = []) => resultHeadline({ cleared, debtNoEffect, units });

  it('EXIT-02: an exit leads the headline, whatever else happened', () => {
    assert.equal(head('required_assessment', null, [u(false), u(true)]), 'Retention locked in.');
    assert.equal(head(null, 'not_qualifying', [u(true)]), 'Retention locked in.');
  });

  it('POST-02: celebrates only what was cleared; a low score is "Not cleared yet", never failed', () => {
    assert.equal(head('required_assessment', null, [u(false)]), "Today's review is done.");
    assert.equal(head('debt_item', null), 'Backlog quiz cleared.');
    assert.equal(head(null, 'not_qualifying'), 'Not cleared yet.');
    for (const reason of ['already_resolved', 'target_not_outstanding', 'no_target', 'not_unlock_capable', 'gdl', null]) assert.equal(head(null, reason), 'Quiz submitted.');
    for (const h of [head(null, 'not_qualifying'), head(null, null)]) assert.doesNotMatch(h, /fail|congrat/i);
  });

  it('the quiz label names the kind and the submission day', () => {
    assert.equal(quizLabel({ kind: 'primary', submittedOn: '2026-12-11' }), "Today's review quiz · Fri 11 Dec");
    assert.equal(quizLabel({ kind: 'debt_clearing', submittedOn: '2026-12-11' }), 'Backlog quiz · Fri 11 Dec');
  });

  it("POST-01: the score hint follows the server's qualifying flag and names no threshold", () => {
    assert.equal(scoreHint({ qualifying: true }), 'Qualifying · not a mastery score');
    assert.equal(scoreHint({ qualifying: false }), 'Not qualifying yet · not a mastery score');
    for (const q of [true, false]) assert.doesNotMatch(scoreHint({ qualifying: q }), /\d/);
  });

  it('DESIGN §4: readiness is never a guessed 0%; no evidence leaves it unchanged', () => {
    assert.deepEqual(readinessTile({ readiness: { overall: 0.78, changedChapterIds: [], reasons: [] } }), { value: '78%', assessed: true, hint: "From this quiz's evidence" });
    assert.equal(readinessTile({ readiness: { overall: null, changedChapterIds: [], reasons: [] } }).value, 'Not yet assessed');
    assert.equal(readinessTile({ readiness: null }).value, 'Unchanged');
  });

  it('EXIT-02: the next review is the earliest among units that did not exit', () => {
    assert.equal(nextReviewOn([u(false, '2026-12-14'), u(true, '2026-12-12'), u(false, '2026-12-13')]), '2026-12-13');
    assert.equal(nextReviewOn([u(true, '2026-12-12'), u(false, null)]), null);
    assert.equal(nextReviewOn([]), null);
  });
});
