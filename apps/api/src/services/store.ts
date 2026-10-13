/** Loading and persisting a journey's state (D-09 §3.1). Derived rows record both versions and the event sequence. */
import { createDebtState, ENGINE_VERSION, type AssessedResponse, type DebtState, type LocalDate, type LuState, type ReadinessSnapshot } from '@mars/core';
import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.ts';
import { PARAMS, type DayChanges, type JourneyState, type LedgerDay } from './engine.ts';

type Db = Kysely<Database>;

export async function loadState(db: Db, journeyId: string, startedOn: LocalDate): Promise<JourneyState> {
  const [luRows, debtRow, ledgerRows, responseRows, snapshotRow] = await Promise.all([
    db.selectFrom('lu_state').select(['learning_unit_id', 'state']).where('journey_id', '=', journeyId).orderBy('learning_unit_id').execute(),
    db.selectFrom('debt_state').select(['state']).where('journey_id', '=', journeyId).executeTakeFirst(),
    db.selectFrom('day_ledger').select(['local_date', 'required_lu_ids', 'closed_at']).where('journey_id', '=', journeyId).orderBy('local_date').execute(),
    db
      .selectFrom('quiz_response')
      .select(['question_id', 'topic_ids', 'correct', 'level', 'source', 'exam_equivalent', 'first_time'])
      .where('journey_id', '=', journeyId)
      .where('answered', '=', true)
      .orderBy('event_seq')
      .orderBy('ord')
      .execute(),
    db.selectFrom('readiness_snapshot').select(['snapshot']).where('journey_id', '=', journeyId).orderBy('event_seq', 'desc').limit(1).executeTakeFirst(),
  ]);
  const history: AssessedResponse[] = responseRows.map((r) => ({
    topicIds: r.topic_ids,
    correct: r.correct,
    level: r.level as 1 | 2 | 3 | 4,
    source: r.source,
    examEquivalent: r.exam_equivalent,
    firstTime: r.first_time,
    baseline: false,
  }));
  return {
    startedOn,
    lus: new Map(luRows.map((r) => [r.learning_unit_id, r.state as LuState])),
    debt: (debtRow?.state as DebtState | undefined) ?? createDebtState(),
    ledger: new Map(ledgerRows.map((r) => [r.local_date as LocalDate, { required: r.required_lu_ids, closed: r.closed_at !== null } satisfies LedgerDay])),
    history,
    answered: new Set(responseRows.map((r) => r.question_id)),
    snapshot: (snapshotRow?.snapshot as ReadinessSnapshot | undefined) ?? null,
  };
}

export async function persistDayChanges(db: Db, journeyId: string, changes: DayChanges, now: Date): Promise<void> {
  for (const o of changes.opened) {
    await db.insertInto('day_ledger').values({ journey_id: journeyId, local_date: o.day, required_lu_ids: o.required === null ? null : [...o.required], opened_at: now, closed_at: null }).execute();
  }
  for (const day of changes.closed) {
    await db.updateTable('day_ledger').set({ closed_at: now }).where('journey_id', '=', journeyId).where('local_date', '=', day).where('closed_at', 'is', null).execute();
  }
}

export async function persistLus(db: Db, journeyId: string, state: JourneyState, luIds: readonly string[], seq: number, now: Date): Promise<void> {
  for (const luId of luIds) {
    const value = JSON.stringify(state.lus.get(luId));
    await db
      .insertInto('lu_state')
      .values({ journey_id: journeyId, learning_unit_id: luId, state: value, parameter_set_version: PARAMS.version, engine_version: ENGINE_VERSION, as_of_event_seq: seq, updated_at: now })
      .onConflict((oc) =>
        oc.columns(['journey_id', 'learning_unit_id']).doUpdateSet({ state: value, parameter_set_version: PARAMS.version, engine_version: ENGINE_VERSION, as_of_event_seq: seq, updated_at: now }),
      )
      .execute();
  }
}

export async function persistDebt(db: Db, journeyId: string, debt: DebtState, seq: number, now: Date): Promise<void> {
  const value = JSON.stringify(debt);
  await db
    .insertInto('debt_state')
    .values({ journey_id: journeyId, state: value, parameter_set_version: PARAMS.version, engine_version: ENGINE_VERSION, as_of_event_seq: seq, updated_at: now })
    .onConflict((oc) => oc.column('journey_id').doUpdateSet({ state: value, parameter_set_version: PARAMS.version, engine_version: ENGINE_VERSION, as_of_event_seq: seq, updated_at: now }))
    .execute();
}

export async function persistSnapshot(db: Db, journeyId: string, snapshot: ReadinessSnapshot, seq: number): Promise<void> {
  await db
    .insertInto('readiness_snapshot')
    .values({ journey_id: journeyId, event_seq: seq, trigger: snapshot.trigger, snapshot: JSON.stringify(snapshot), parameter_set_version: snapshot.parameterSetVersion, engine_version: snapshot.engineVersion })
    .execute();
}
