/**
 * Q-38 and Q-49 at ingestion. Q-38: an official PYQ's marks decide its level and points (1 mark → L3, 2 marks → L4,
 * points = marks). Q-49: in a version that declares it, every question's duration is set by its level (L1 20 s,
 * L2 40 s, L3 120 s, L4 180 s); a version holding official PYQs must declare it. Anything else is rejected before a
 * row is written.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Q49_SECONDS_BY_LEVEL, ReferenceDataError, validateFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { FIXTURE } from './support/workflow.ts';

type Question = ReferenceFixture['questions'][number];

const PYQ_SOURCE = {
  id: 'gate-cse-2099',
  type: 'official_pyq',
  name: 'GATE CSE 2099',
  authority: 'GATE organising institute',
  aiGenerated: false,
  note: 'Test source.',
} as const;

const Q49 = { 1: 20, 2: 40, 3: 120, 4: 180 } as const;

/** The development fixture under Q-49: the rule declared and every practice question timed by its level. */
function q49Fixture(): ReferenceFixture {
  return {
    ...FIXTURE,
    syllabusVersion: { ...FIXTURE.syllabusVersion, questionDurationRule: 'Q-49' },
    questions: FIXTURE.questions.map((q) => ({ ...q, durationSeconds: Q49[q.level] })),
  };
}

function withPyq(patch: Partial<Question>, base: ReferenceFixture = q49Fixture()): ReferenceFixture {
  const pyq: Question = { ...base.questions[0]!, id: 'pyq.test.q1', sourceId: PYQ_SOURCE.id, officialPyq: true, level: 3, points: 1, durationSeconds: 120, ...patch };
  return { ...base, questionSources: [...base.questionSources, PYQ_SOURCE], questions: [...base.questions, pyq] };
}

function rejects(f: ReferenceFixture, rule: RegExp, message: RegExp, questionId: RegExp = /pyq\.test\.q1/): void {
  assert.throws(
    () => validateFixture(f),
    (e: unknown) => e instanceof ReferenceDataError && questionId.test(e.message) && rule.test(e.message) && message.test(e.message),
  );
}

describe('Q-38: official PYQ level and points follow the marks', () => {
  it('accepts a 1-mark PYQ at L3 and a 2-mark PYQ at L4', () => {
    assert.doesNotThrow(() => validateFixture(withPyq({ points: 1, level: 3, durationSeconds: 120 })));
    assert.doesNotThrow(() => validateFixture(withPyq({ points: 2, level: 4, durationSeconds: 180 })));
  });

  it('rejects points other than 1 or 2', () => {
    rejects(withPyq({ points: 3, level: 4, durationSeconds: 180 }), /Q-38/, /points must be 1 or 2, not 3/);
    rejects(withPyq({ points: 0.5, level: 3, durationSeconds: 120 }), /Q-38/, /points must be 1 or 2, not 0.5/);
  });

  it('rejects a level that does not match the marks', () => {
    rejects(withPyq({ points: 1, level: 4, durationSeconds: 180 }), /Q-38/, /1-mark official PYQ is L3, not L4/);
    rejects(withPyq({ points: 2, level: 3, durationSeconds: 120 }), /Q-38/, /2-mark official PYQ is L4, not L3/);
    rejects(withPyq({ points: 1, level: 2, durationSeconds: 40 }), /Q-38/, /1-mark official PYQ is L3, not L2/);
  });

  it('does not apply to practice material', () => {
    assert.doesNotThrow(() => validateFixture({ ...FIXTURE, questions: FIXTURE.questions.map((q) => ({ ...q, points: 2 })) }));
  });
});

describe('Q-49: question durations by level', () => {
  it('the rule is L1 20 s, L2 40 s, L3 120 s, L4 180 s', () => {
    assert.deepEqual(Q49_SECONDS_BY_LEVEL, Q49);
  });

  it('accepts every level at its Q-49 duration, practice and PYQ alike', () => {
    assert.doesNotThrow(() => validateFixture(q49Fixture()));
    assert.doesNotThrow(() => validateFixture(withPyq({ points: 1, level: 3, durationSeconds: 120 })));
    assert.doesNotThrow(() => validateFixture(withPyq({ points: 2, level: 4, durationSeconds: 180 })));
  });

  it('rejects a PYQ duration other than its level\'s, including the retired 120 s per mark', () => {
    rejects(withPyq({ points: 2, level: 4, durationSeconds: 240 }), /Q-49/, /an L4 question lasts 180 s, not 240 s/);
    rejects(withPyq({ points: 1, level: 3, durationSeconds: 60 }), /Q-49/, /an L3 question lasts 120 s, not 60 s/);
  });

  it('rejects a practice question at the wrong duration for its level, naming the question', () => {
    const base = q49Fixture();
    for (const level of [1, 2] as const) {
      const target = base.questions.find((q) => q.level === level)!;
      const f = { ...base, questions: base.questions.map((q) => (q.id === target.id ? { ...q, durationSeconds: Q49[level] + 1 } : q)) };
      const id = new RegExp(target.id.replaceAll('.', '\\.'));
      rejects(f, /Q-49/, new RegExp(`an L${level} question lasts ${Q49[level]} s, not ${Q49[level] + 1} s`), id);
    }
  });

  it('rejects an unknown duration rule', () => {
    const f = { ...FIXTURE, syllabusVersion: { ...FIXTURE.syllabusVersion, questionDurationRule: 'Q-38' } } as unknown as ReferenceFixture;
    assert.throws(() => validateFixture(f), (e: unknown) => e instanceof ReferenceDataError && /unknown questionDurationRule "Q-38"/.test(e.message));
  });

  it('rejects an official PYQ in a version that does not declare Q-49', () => {
    rejects(withPyq({ points: 1, level: 3, durationSeconds: 120 }, FIXTURE), /Q-49/, /must declare questionDurationRule "Q-49"/);
  });

  it('a version that does not declare it keeps its authored durations (the development fixture)', () => {
    assert.equal(FIXTURE.syllabusVersion.questionDurationRule, undefined);
    assert.ok(FIXTURE.questions.some((q) => q.durationSeconds !== Q49[q.level]));
    assert.doesNotThrow(() => validateFixture(FIXTURE));
  });
});
