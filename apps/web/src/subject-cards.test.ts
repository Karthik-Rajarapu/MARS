import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChapterReadinessView, ProgressChapter, ProgressUnit } from '@mars/contracts';
import { carouselLayout, COMING_SOON_FOOTER, frontIndex, notAssessedFooter, NOT_STARTED_FOOTER, shortestTurn, subjectCards } from './subject-cards.ts';

const unit = (status: ProgressUnit['status']): ProgressUnit => ({
  learningUnitId: `u-${status}`,
  title: 'U',
  status,
  masteryLevel: status === 'in_review' ? 1 : null,
  nextDueOn: status === 'in_review' ? '2026-12-20' : null,
});
const topics = (...statuses: ProgressUnit['status'][]) => [{ topicId: 't', title: 'T', units: statuses.map(unit) }];

const assessedView: ChapterReadinessView = {
  chapterId: 'algo',
  title: 'Algorithms',
  readiness: 0.62,
  coverage: 0.41,
  mainWeakness: 'Hashing',
  assessed: true,
  components: { retention: 0.5, mastery: 0.25, accuracy: 0.8, pyq: null, examLevel: 'not_answered' },
};
const chapter = (over: Partial<ProgressChapter>): ProgressChapter => ({ chapterId: 'c', title: 'C', readiness: null, started: false, topics: [], ...over });

// Syllabus order: Engineering Mathematics (1), Algorithms (2, assessed), Computer Networks (3, assessed-flag false).
const CHAPTERS: ProgressChapter[] = [
  chapter({ chapterId: 'em', title: 'Engineering Mathematics', topics: topics('coming_soon', 'coming_soon') }),
  chapter({ chapterId: 'algo', title: 'Algorithms', readiness: assessedView, started: true, topics: topics('in_review', 'not_started') }),
  chapter({
    chapterId: 'cn',
    title: 'Computer Networks',
    // Present in the snapshot but not assessed (coverage 0): the core's flag, shown as not yet assessed, never 0%.
    readiness: { ...assessedView, chapterId: 'cn', title: 'Computer Networks', readiness: 0, coverage: 0, mainWeakness: null, assessed: false, components: null },
    started: true,
    topics: topics('in_review', 'in_review', 'coming_soon'),
  }),
];

describe('Q-54 subject cards: never a number without assessment (RDY-03, D-04 §3.5, DESIGN §4)', () => {
  it('a subject that is not assessed shows no percentage anywhere, even when the snapshot has a 0 for it', () => {
    for (const card of subjectCards(CHAPTERS).filter((c) => !c.assessed)) {
      assert.equal(card.assessed, false);
      if (card.assessed) continue;
      assert.equal(card.status, 'Not yet assessed');
      assert.doesNotMatch(JSON.stringify(card), /\d+%/);
    }
  });

  it('an assessed subject shows its real readiness, coverage and Retention, Mastery, Quiz accuracy', () => {
    const card = subjectCards(CHAPTERS).find((c) => c.chapterId === 'algo');
    assert.ok(card?.assessed);
    assert.equal(card.readiness, '62%');
    assert.equal(card.footer, 'COVERAGE 41%');
    assert.deepEqual(card.bars, [
      { label: 'Retention', value: '50%', fraction: 0.5 },
      { label: 'Mastery', value: '25%', fraction: 0.25 },
      { label: 'Quiz accuracy', value: '80%', fraction: 0.8 },
    ]);
    assert.equal(card.weakest, 'Hashing');
    assert.equal(card.accessibleName, 'Algorithms, subject 2. Readiness 62%. Retention 50%, Mastery 25%, Quiz accuracy 80%. Weakest: Hashing. Coverage 41%. Opens Progress.');
  });

  it('no "Weakest" line when the server gives no main weakness', () => {
    const card = subjectCards([chapter({ chapterId: 'algo', readiness: { ...assessedView, mainWeakness: null } })])[0];
    assert.ok(card?.assessed);
    assert.equal(card.weakest, null);
    assert.doesNotMatch(card.accessibleName, /Weakest/);
  });
});

describe('Q-54 subject cards: order and numbering', () => {
  it('assessed subjects first, then the rest in syllabus order; the number is the syllabus position', () => {
    const cards = subjectCards(CHAPTERS);
    assert.deepEqual(
      cards.map((c) => [c.number, c.title]),
      [
        ['02', 'Algorithms'],
        ['01', 'Engineering Mathematics'],
        ['03', 'Computer Networks'],
      ],
    );
  });
});

describe('Q-54 subject cards: footer of a subject that is not assessed (Q-39)', () => {
  it('"QUESTIONS COMING SOON" only when every unit is coming soon', () => {
    assert.equal(notAssessedFooter({ topics: topics('coming_soon', 'coming_soon') }), COMING_SOON_FOOTER);
    assert.notEqual(notAssessedFooter({ topics: topics('coming_soon', 'not_started') }), COMING_SOON_FOOTER);
  });
  it('"N UNITS IN REVIEW" when units are in review, otherwise "NOT STARTED"', () => {
    assert.equal(notAssessedFooter({ topics: topics('in_review', 'in_review', 'coming_soon') }), '2 UNITS IN REVIEW');
    assert.equal(notAssessedFooter({ topics: topics('in_review', 'not_started') }), '1 UNIT IN REVIEW');
    assert.equal(notAssessedFooter({ topics: topics('not_started', 'coming_soon') }), NOT_STARTED_FOOTER);
    assert.equal(notAssessedFooter({ topics: [] }), NOT_STARTED_FOOTER);
  });
});

describe('Q-54 carousel layout and ring geometry', () => {
  it('prefers-reduced-motion renders the static grid; otherwise the ring', () => {
    assert.equal(carouselLayout(true), 'grid');
    assert.equal(carouselLayout(false), 'ring');
  });
  it('the front card follows the ring angle', () => {
    assert.equal(frontIndex(0, 10), 0);
    assert.equal(frontIndex(36, 10), 1);
    assert.equal(frontIndex(350, 10), 0);
    assert.equal(frontIndex(-36, 10), 9);
    assert.equal(frontIndex(719, 10), 0);
  });
  it('turns the short way round', () => {
    assert.equal(shortestTurn(0, 36), 36);
    assert.equal(shortestTurn(10, 350), -20);
    assert.equal(shortestTurn(350, 10), 20);
    assert.equal(shortestTurn(0, 180), 180);
  });
});
