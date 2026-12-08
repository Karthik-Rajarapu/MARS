/**
 * Q-38 at ingestion: an official PYQ's marks decide its level, points and duration.
 * 1 mark → L3, 120 s; 2 marks → L4, 240 s. Anything else is rejected before a row is written.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ReferenceDataError, validateFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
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

function withPyq(patch: Partial<Question>): ReferenceFixture {
  const base = FIXTURE.questions[0]!;
  const pyq: Question = { ...base, id: 'pyq.test.q1', sourceId: PYQ_SOURCE.id, officialPyq: true, level: 3, points: 1, durationSeconds: 120, ...patch };
  return { ...FIXTURE, questionSources: [...FIXTURE.questionSources, PYQ_SOURCE], questions: [...FIXTURE.questions, pyq] };
}

function rejects(patch: Partial<Question>, message: RegExp): void {
  assert.throws(
    () => validateFixture(withPyq(patch)),
    (e: unknown) => e instanceof ReferenceDataError && /pyq\.test\.q1/.test(e.message) && /Q-38/.test(e.message) && message.test(e.message),
  );
}

describe('Q-38: official PYQ level, points and duration follow the marks', () => {
  it('accepts a 1-mark PYQ at L3 for 120 s and a 2-mark PYQ at L4 for 240 s', () => {
    assert.doesNotThrow(() => validateFixture(withPyq({ points: 1, level: 3, durationSeconds: 120 })));
    assert.doesNotThrow(() => validateFixture(withPyq({ points: 2, level: 4, durationSeconds: 240 })));
  });

  it('rejects points other than 1 or 2', () => {
    rejects({ points: 3, level: 4, durationSeconds: 360 }, /points must be 1 or 2, not 3/);
    rejects({ points: 0.5, level: 3, durationSeconds: 60 }, /points must be 1 or 2, not 0.5/);
  });

  it('rejects a level that does not match the marks', () => {
    rejects({ points: 1, level: 4, durationSeconds: 120 }, /1-mark official PYQ is L3, not L4/);
    rejects({ points: 2, level: 3, durationSeconds: 240 }, /2-mark official PYQ is L4, not L3/);
    rejects({ points: 1, level: 2, durationSeconds: 120 }, /1-mark official PYQ is L3, not L2/);
  });

  it('rejects a duration other than 120 s per mark', () => {
    rejects({ points: 1, level: 3, durationSeconds: 60 }, /lasts 120 s \(120 s per mark\), not 60 s/);
    rejects({ points: 2, level: 4, durationSeconds: 120 }, /lasts 240 s \(120 s per mark\), not 120 s/);
  });

  it('does not apply to practice material', () => {
    assert.doesNotThrow(() => validateFixture({ ...FIXTURE, questions: FIXTURE.questions.map((q) => ({ ...q, points: 2, durationSeconds: 120 })) }));
  });
});
