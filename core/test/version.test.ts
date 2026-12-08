/**
 * Version metadata (TECHNICAL_ARCHITECTURE §3.3, audit F7): every derived result records both the
 * parameter-set version and the engine/model version, and the two are independent.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scoreAttempt } from '../src/assessment/assessment.ts';
import { applyAttemptToDebt, closeDebtDay, createDebtState } from '../src/debt/debt.ts';
import { applyLuEvidence, reenterRetentionCycle, type LuState } from '../src/evidence/evidence.ts';
import { computeImportance } from '../src/importance/importance.ts';
import * as core from '../src/index.ts';
import { applyMasteryEvidence, createMasteryState } from '../src/mastery/mastery.ts';
import { PARAMETER_SET_V2, type ParameterSet } from '../src/parameters.ts';
import { computeReadinessSnapshot } from '../src/readiness/readiness.ts';
import { applyRetentionEvidence, createRetentionState } from '../src/retention/retention.ts';
import {
  applyAssessmentToSchedule,
  applyRelearnToSchedule,
  applySyllabusRemovalToSchedule,
  createRevisionSchedule,
} from '../src/scheduling/interval.ts';
import { ENGINE_VERSION } from '../src/version.ts';
import { ANCHOR, day, withStatus } from './support.ts';

/** A parameter set with its own version label, to show the two versions are different concepts. */
const P: ParameterSet = { ...PARAMETER_SET_V2, version: 'test-v9' };

type Versioned = { readonly parameterSetVersion: string; readonly engineVersion: string };

function assertVersions(result: Versioned, label: string): void {
  assert.equal(result.parameterSetVersion, 'test-v9', `${label}: parameterSetVersion`);
  assert.equal(result.engineVersion, ENGINE_VERSION, `${label}: engineVersion`);
}

describe('engine/model version contract (audit F7)', () => {
  it('ENGINE_VERSION is a pinned semantic version, exported from the public entry point', () => {
    assert.equal(ENGINE_VERSION, '1.1.0', 'changing derived results requires an explicit, reviewed version bump');
    assert.ok(/^\d+\.\d+\.\d+$/.test(ENGINE_VERSION));
    assert.equal(core.ENGINE_VERSION, ENGINE_VERSION);
  });

  it('every derived result records both versions: retention, schedule, mastery, pipeline, re-entry', () => {
    const r = { correct: true, difficulty: 0, mappedLuCount: 1 };
    const retention = createRetentionState(ANCHOR, P);
    assertVersions(applyRetentionEvidence({ state: retention, status: 'active', attemptKind: 'primary_recommended', responses: [r], assessedOn: day(1), scheduledIntervalDays: 1 }, P), 'retention applied');
    assertVersions(applyRetentionEvidence({ state: retention, status: 'active', attemptKind: 'baseline', responses: [r], assessedOn: day(1), scheduledIntervalDays: 1 }, P), 'retention not applied');

    const schedule = createRevisionSchedule(ANCHOR, P);
    assertVersions(schedule, 'schedule created');
    const input = { schedule: schedule.schedule, assessedOn: day(1), accuracy: 1, updatedHalfLifeDays: 5, confidence: null, levelFourAttained: false, exitedThisEvent: false, examAttemptOn: null };
    assertVersions(applyAssessmentToSchedule(input, P), 'schedule assessed');
    assertVersions(applyAssessmentToSchedule({ ...input, schedule: withStatus(schedule.schedule, 'exited') }, P), 'schedule C1');
    assertVersions(applyRelearnToSchedule(schedule.schedule, day(0), P), 'relearn');
    assertVersions(applySyllabusRemovalToSchedule(schedule.schedule, P), 'syllabus removal');

    const m = { level: 1 as const, correct: true, source: 'trusted' as const, examEquivalent: false, mappedLuCount: 1, firstTime: true };
    const masteryInput = { state: createMasteryState(), status: 'active' as const, attemptKind: 'primary_recommended' as const, responses: [m], assessedOn: day(1), anchorOn: ANCHOR, retentionBefore: null, retentionAfter: 1 };
    assertVersions(applyMasteryEvidence(masteryInput, P), 'mastery applied');
    assertVersions(applyMasteryEvidence({ ...masteryInput, status: 'exited' }, P), 'mastery frozen');

    const lu: LuState = { retention, mastery: createMasteryState(), schedule: schedule.schedule };
    assertVersions(applyLuEvidence({ state: lu, attemptKind: 'primary_recommended', responses: [{ ...r, ...m }], assessedOn: day(1), confidence: null, examAttemptOn: null }, P), 'pipeline');
    const exited: LuState = { ...lu, schedule: withStatus(lu.schedule, 'exited') };
    assertVersions(reenterRetentionCycle({ state: exited, confirmedOn: day(1) }, P), 're-entry');
  });

  it('every derived result records both versions: scoring, debt, importance, readiness snapshot and chapters', () => {
    const s = scoreAttempt({ status: 'submitted', questions: [{ questionId: 'q', pointsPossible: 1, answer: { pointsEarned: 1 } }] }, P);
    assertVersions(s, 'score');
    assertVersions(applyAttemptToDebt(createDebtState(), { kind: 'primary_recommended', on: day(1), issuedFor: { kind: 'required_assessment' }, score: s }, P), 'debt attempt');
    assertVersions(applyAttemptToDebt(createDebtState(), { kind: 'extension', on: day(1), issuedFor: null, score: s }, P), 'debt no effect');
    assertVersions(closeDebtDay(createDebtState(), day(1), { dueLuIds: ['a'] }, P), 'debt close');

    const importance = computeImportance(
      { chapters: [{ id: 'c', firstAppearedOn: ANCHOR, officialFigure: null, topics: [{ id: 't', firstAppearedOn: ANCHOR, officialFigure: null }] }], sections: [], papers: [] },
      P,
    );
    assertVersions(importance, 'importance');
    const snapshot = computeReadinessSnapshot(
      { importance, bank: [{ topicId: 't', hasOfficialPyqs: true, hasExamLevelQuestions: true }], lus: [], responses: [], trigger: { kind: 'syllabus_change' }, previous: null },
      P,
    );
    assertVersions(snapshot, 'readiness snapshot');
    for (const chapter of snapshot.chapters) assertVersions(chapter, `chapter ${chapter.chapterId}`);
  });

  it('model_version_change explains both versions; untouched chapters keep the versions that computed them', () => {
    const importance = computeImportance(
      { chapters: [{ id: 'c', firstAppearedOn: ANCHOR, officialFigure: null, topics: [{ id: 't', firstAppearedOn: ANCHOR, officialFigure: null }] }], sections: [], papers: [] },
      PARAMETER_SET_V2,
    );
    const input = { importance, bank: [{ topicId: 't', hasOfficialPyqs: true, hasExamLevelQuestions: true }], lus: [], responses: [] };
    const v1 = computeReadinessSnapshot({ ...input, trigger: { kind: 'syllabus_change' }, previous: null }, PARAMETER_SET_V2);
    const v9 = computeReadinessSnapshot({ ...input, trigger: { kind: 'model_version_change' }, previous: v1 }, P);
    assert.ok(v9.reasons.some((r) => r.code === 'RDY_MODEL_VERSION_RECOMPUTE' && r.subject === `${PARAMETER_SET_V2.version}@${ENGINE_VERSION}→test-v9@${ENGINE_VERSION}`));
    const kept = computeReadinessSnapshot({ ...input, trigger: { kind: 'assessment', answeredTopicIds: [], changedLuIds: [] }, previous: v1 }, P);
    assert.equal(kept.chapters[0]?.parameterSetVersion, PARAMETER_SET_V2.version, 'an untouched chapter keeps the record of what computed it');
    assert.equal(kept.parameterSetVersion, 'test-v9');
  });
});
