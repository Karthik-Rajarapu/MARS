/**
 * Q-51 "enough to advance, or carry forward" (D-26 `qs-3`) through the API, on real PostgreSQL: each due unit is given
 * N_MIN questions at its target level (or every unseen one if fewer exist), or none today and stays due (DEBT-02).
 * Every answer is correct, chosen from the fixture's answer keys; every judgement is the server's own.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { QuizResult, QuizView } from '@mars/contracts';
import { PARAMETER_SET_V2 } from '@mars/core';
import { ingestFixture, readFixture, type ReferenceFixture } from '../src/reference/ingest.ts';
import { verifyJourney } from '../src/services/replay.ts';
import { call, type TestApp } from './support/harness.ts';
import { DAY0, dashboard, enrol, FIXTURE as DEV, journeyIdOf, middayOf, setup } from './support/workflow.ts';

const N_MIN = PARAMETER_SET_V2.mastery.minWeightedEvidence;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

interface UnitInfo {
  readonly learningUnitId: string;
  readonly status: string;
  readonly anchorOn: string;
  readonly nextDueOn: string | null;
  readonly masteryLevel: number;
}

/** A student following one fixture through the API, all answers correct. */
class Student {
  readonly answered = new Set<string>();
  readonly t: TestApp;
  readonly token: string;
  readonly f: ReferenceFixture;
  constructor(t: TestApp, token: string, f: ReferenceFixture) {
    this.t = t;
    this.token = token;
    this.f = f;
  }
  get questions() {
    return new Map(this.f.questions.map((q) => [q.id, q]));
  }
  async goTo(day: number) {
    this.t.clock.set(middayOf(day));
    return dashboard(this.t, this.token);
  }
  async log(luIds: readonly string[]) {
    const units = this.f.learningUnits.filter((u) => luIds.includes(u.id));
    assert.equal(units.length, luIds.length);
    const r = await call(this.t.app, 'POST', '/api/journey/learning-sessions', this.token, {
      topicIds: [...new Set(units.flatMap((u) => u.topicIds))],
      learningUnitIds: [...luIds],
      perceivedDifficulty: 'medium',
      depth: 'working',
    }, { 'idempotency-key': crypto.randomUUID() });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  /** Builds today's primary quiz and answers every question correctly. */
  async takePrimary(): Promise<{ quiz: QuizView; result: QuizResult }> {
    const built = await call(this.t.app, 'POST', '/api/journey/quizzes', this.token, { kind: 'primary' });
    assert.equal(built.status, 200, JSON.stringify(built.body));
    const quiz = built.body as QuizView;
    const answers = quiz.questions.map((q) => ({ questionId: q.questionId, selectedOption: this.questions.get(q.questionId)!.answer }));
    const submitted = await call(this.t.app, 'POST', `/api/journey/quizzes/${quiz.quizId}/submission`, this.token, { answers });
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    return { quiz, result: submitted.body as QuizResult };
  }
}

/** The unit and target level each question was selected for, from the server's own reason (QZ-04). */
function attribution(f: ReferenceFixture, quiz: QuizView): { luId: string; target: number; level: number; seconds: number; id: string }[] {
  const byTitle = new Map(f.learningUnits.map((u) => [u.title, u.id]));
  const questions = new Map(f.questions.map((q) => [q.id, q]));
  return quiz.questions.map((q) => {
    const m = /^Review of (.+), due .+ \(target L(\d)\)$/.exec(q.reason);
    assert.ok(m, q.reason);
    const luId = byTitle.get(m[1]!);
    assert.ok(luId, m[1]);
    return { luId, target: Number(m[2]), level: q.level, seconds: questions.get(q.questionId)!.durationSeconds, id: q.questionId };
  });
}

/**
 * Q-51 "never a thin slice": every unit in the quiz has its whole block at its target level: N_MIN when at least that
 * many target-level questions are unseen, otherwise one question (it cannot advance today). Units due but absent were carried.
 */
function assertBlocks(f: ReferenceFixture, quiz: QuizView, due: readonly UnitInfo[], answeredBefore: ReadonlySet<string>, label: string): string[] {
  const picked = attribution(f, quiz);
  const included = new Set(picked.map((p) => p.luId));
  for (const luId of included) {
    const unit = due.find((u) => u.learningUnitId === luId);
    assert.ok(unit, `${label}: ${luId} is in the quiz but was not due`);
    const target = Math.min(unit.masteryLevel + 1, 4);
    const unseen = f.questions.filter((q) => q.learningUnitIds.includes(luId) && q.level === target && !answeredBefore.has(q.id)).length;
    const block = unseen >= N_MIN[target - 1]! ? N_MIN[target - 1]! : 1;
    const atTarget = picked.filter((p) => p.luId === luId && p.level === target).length;
    assert.ok(atTarget >= block, `${label}: ${luId} got ${atTarget} L${target} questions, its block is ${block} (Q-51)`);
  }
  return due.map((u) => u.learningUnitId).filter((id) => !included.has(id));
}

function dueUnits(d: { today: string; units: UnitInfo[] }): UnitInfo[] {
  return d.units.filter((u) => u.status === 'active' && u.nextDueOn !== null && daysBetween(u.nextDueOn, d.today) >= 0);
}

const short = (id: string) => id.replace(/^gate-cse-2027\.1\.(lu\.)?/, '').replace(/^test\.q51\./, '');

function printQuiz(f: ReferenceFixture, label: string, quiz: QuizView, carried: readonly string[], result?: QuizResult): void {
  const picked = attribution(f, quiz);
  console.log(`# ${label}: ${quiz.questions.length} questions, ${quiz.estimatedSeconds} s`);
  for (const p of picked) console.log(`#   ${short(p.luId).padEnd(28)} L${p.level} (target L${p.target}) ${String(p.seconds).padStart(3)} s  ${short(p.id)}`);
  console.log(`#   carried forward: ${carried.length === 0 ? 'none' : carried.map(short).join(', ')}`);
  if (result !== undefined) console.log(`#   after: ${result.units.map((u) => `${short(u.learningUnitId)} L${u.masteryAfter}${u.exited ? ' EXITED' : ` next ${u.nextDueOn}`}`).join('; ')}`);
}

// ── 1. Two exit reviews on one day (synthetic, test-only content) ─────────────────────────────────

/**
 * Real content has one unit able to exit (asymptotics), so this builds a test-only syllabus version in memory, loaded
 * into this test's database only. Its L3/L4 questions need weight 1.0, which only an official-PYQ source gives (D-03
 * §3.1); the source is named so nobody can mistake it for a real paper. It is never written to a reference fixture.
 */
function twoUnitFixture(): ReferenceFixture {
  const SOURCE_PRACTICE = 'test.q51.practice';
  const SOURCE_SYNTHETIC = 'test.q51.synthetic';
  const units = ['a', 'b'];
  const questions: ReferenceFixture['questions'][number][] = [];
  for (const u of units) {
    const add = (level: 1 | 2 | 3 | 4, count: number) => {
      for (let n = 1; n <= count; n++) {
        questions.push({
          id: `test.q51.${u}.l${level}.${n}`,
          sourceId: level <= 2 ? SOURCE_PRACTICE : SOURCE_SYNTHETIC,
          learningUnitIds: [`test.q51.lu.${u}`],
          level,
          durationSeconds: { 1: 20, 2: 40, 3: 120, 4: 180 }[level],
          points: level === 3 ? 1 : level === 4 ? 2 : 1,
          stem: `TEST ONLY synthetic question ${u} L${level} #${n}`,
          options: ['right', 'wrong'],
          answer: 0,
          ...(level >= 3 ? { officialPyq: true } : {}),
        });
      }
    };
    add(1, 2);
    add(2, 2);
    add(3, 3);
    add(4, 5);
  }
  return {
    formatVersion: 1,
    exam: DEV.exam,
    syllabusVersion: { id: 'test.q51.two-exits', label: 'TEST ONLY Q-51 two exits', effectiveOn: '2026-01-01', sourceNote: 'TEST ONLY: synthetic content for one test database.', questionDurationRule: 'Q-49' },
    chapters: [{ id: 'test.q51.ch', title: 'TEST ONLY chapter', topics: units.map((u) => ({ id: `test.q51.t.${u}`, title: `TEST ONLY topic ${u}` })) }],
    learningUnits: units.map((u) => ({ id: `test.q51.lu.${u}`, title: `TEST ONLY unit ${u.toUpperCase()}`, description: 'TEST ONLY', topicIds: [`test.q51.t.${u}`] })),
    questionSources: [
      { id: SOURCE_PRACTICE, type: 'practice_material', name: 'TEST ONLY practice', authority: 'test', aiGenerated: false, note: 'TEST ONLY' },
      { id: SOURCE_SYNTHETIC, type: 'official_pyq', name: 'TEST ONLY – synthetic, not a real paper', authority: 'test', aiGenerated: false, note: 'TEST ONLY – synthetic, not a real paper' },
    ],
    questions,
  };
}

describe('Q-51 DEBT-02 EXIT-01: two exit reviews on one day (test-only content)', () => {
  const F = twoUnitFixture();
  const [A, B] = ['test.q51.lu.a', 'test.q51.lu.b'];
  let t: TestApp;
  let s: Student;
  const quizzes = new Map<number, { quiz: QuizView; result: QuizResult; carried: string[] }>();

  before(async () => {
    t = await setup();
    assert.equal(await ingestFixture(t.database.handle.db, F), 'loaded'); // the last version ingested is active (SYL-04)
    s = new Student(t, await enrol(t, 'q51-two-exits'), F);
    await s.goTo(0);
    await s.log([A, B]);
    for (const day of [1, 3, 7, 21, 22]) {
      const d = await s.goTo(day);
      assert.equal(d.nextAction.kind, 'take_primary_quiz', `Day ${day}: ${JSON.stringify(d.nextAction)}`);
      const due = dueUnits(d);
      const before = new Set(s.answered);
      const taken = await s.takePrimary();
      for (const q of taken.quiz.questions) s.answered.add(q.questionId);
      quizzes.set(day, { ...taken, carried: assertBlocks(F, taken.quiz, due, before, `Day ${day}`) });
    }
    for (const day of [21, 22]) printQuiz(F, `Two exits, Day ${day}`, quizzes.get(day)!.quiz, quizzes.get(day)!.carried, quizzes.get(day)!.result);
  });
  after(async () => {
    await t.close();
  });

  it('Q-51: on Day 21 unit A gets 5 L4 (900 s) and exits; unit B gets nothing and is carried', () => {
    const day21 = quizzes.get(21)!;
    const picked = attribution(F, day21.quiz);
    assert.deepEqual(picked.map((p) => `${short(p.luId)} L${p.level}`), Array(5).fill('lu.a L4'));
    assert.equal(day21.quiz.estimatedSeconds, 900);
    assert.deepEqual(day21.carried, [B]);
    const a = day21.result.units.find((u) => u.learningUnitId === A)!;
    assert.equal(a.exited, true);
    assert.equal(day21.result.units.some((u) => u.learningUnitId === B), false, 'B is not assessed on Day 21');
  });

  it('DEBT-02: B stays due and exits on Day 22 with at least N_MIN L4 answers', () => {
    const day22 = quizzes.get(22)!;
    const picked = attribution(F, day22.quiz);
    assert.ok(picked.every((p) => p.luId === B));
    assert.ok(picked.filter((p) => p.level === 4).length >= N_MIN[3]);
    const b = day22.result.units.find((u) => u.learningUnitId === B)!;
    assert.equal(b.masteryAfter, 4);
    assert.equal(b.exited, true);
    assert.deepEqual(day22.carried, []);
  });

  it('replay rebuilds the journey with no mismatch', async () => {
    const report = await verifyJourney(t.database.handle.db, await journeyIdOf(t, s.token));
    assert.deepEqual(report.mismatches, []);
  });
});

// ── 2. The staggered simulation on GATE CSE 2027.1, through Day 25 ────────────────────────────────

const F27 = await readFixture(fileURLToPath(new URL('../reference/gate-cse/gate-cse-2027.1.json', import.meta.url)));
const lu = (id: string) => `gate-cse-2027.1.lu.${id}`;
const SCHEDULE: ReadonlyMap<number, readonly string[]> = new Map([
  [3, [lu('alg.asymptotics'), lu('cn.ipv4')]],
  [17, [lu('cn.tcp'), lu('alg.dynamic-programming')]],
  [21, [lu('alg.binary-search-sorting'), lu('alg.mst')]],
  [23, [lu('alg.traversal-shortest-paths'), lu('cn.layering')]],
]);

describe('Q-51 on GATE CSE 2027.1: staggered logging (Days 3, 17, 21, 23), every due quiz all-correct, to Day 25', () => {
  let t: TestApp;
  let s: Student;
  const quizzes = new Map<number, { quiz: QuizView; result: QuizResult; due: UnitInfo[]; carried: string[] }>();

  before(async () => {
    t = await setup();
    assert.equal(await ingestFixture(t.database.handle.db, F27), 'loaded');
    s = new Student(t, await enrol(t, 'q51-staggered'), F27);
    const me = await call(t.app, 'GET', '/api/me', s.token);
    assert.equal(me.body.journey.startedOn, DAY0);
    for (let day = 0; day <= 25; day++) {
      const d = await s.goTo(day);
      if (d.nextAction.kind === 'take_primary_quiz') {
        const due = dueUnits(d);
        const before = new Set(s.answered);
        const { quiz, result } = await s.takePrimary();
        for (const q of quiz.questions) s.answered.add(q.questionId);
        // Asserted on every quiz of the run: never a thin slice.
        quizzes.set(day, { quiz, result, due, carried: assertBlocks(F27, quiz, due, before, `Day ${day}`) });
      }
      const toLog = SCHEDULE.get(day);
      if (toLog !== undefined) await s.log(toLog);
    }
    for (const day of [24, 25]) {
      const q = quizzes.get(day);
      if (q === undefined) console.log(`# Day ${day}: no primary quiz`);
      else printQuiz(F27, `Staggered, Day ${day}`, q.quiz, q.carried, q.result);
    }
  });
  after(async () => {
    await t.close();
  });

  it('Q-49 Q-50: every quiz fits the 900 s budget and the 16-question cap', () => {
    assert.ok(quizzes.size > 0);
    for (const [day, { quiz }] of quizzes) assert.ok(quiz.estimatedSeconds <= 900 && quiz.questions.length <= 16, `Day ${day}`);
  });

  it('Q-51: on Day 24 asymptotics gets its whole L4 block (3) or none; ipv4 (2 L4 in the bank, cannot advance) gets its one-question block or none', () => {
    const day24 = quizzes.get(24);
    assert.ok(day24, 'a primary quiz on Day 24');
    const picked = attribution(F27, day24.quiz);
    for (const [id, block] of [[lu('alg.asymptotics'), 3], [lu('cn.ipv4'), 1]] as const) {
      const unit: UnitInfo | undefined = day24.due.find((u) => u.learningUnitId === id);
      assert.ok(unit, `${id} is due on Day 24`);
      assert.equal(unit.masteryLevel, 3, `${id} reached L3 on Day 10 and targets L4`);
      const l4 = picked.filter((p) => p.luId === id && p.level === 4).length;
      const any = picked.some((p) => p.luId === id);
      assert.ok(any ? l4 >= block : day24.carried.includes(id), `${id}: ${l4} L4 questions`);
    }
  });

  it('DEBT-02: every unit carried on Day 24 is still due on Day 25', () => {
    const day25 = quizzes.get(25);
    for (const id of quizzes.get(24)!.carried) assert.ok(day25?.due.some((u) => u.learningUnitId === id), `${id} is due on Day 25`);
  });

  it('replay rebuilds the journey with no mismatch', async () => {
    const report = await verifyJourney(t.database.handle.db, await journeyIdOf(t, s.token));
    assert.deepEqual(report.mismatches, []);
  });
});
