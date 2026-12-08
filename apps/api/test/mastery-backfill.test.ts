/**
 * Migration 003 (Q-45) on real PostgreSQL: LU states stored before engine 1.2.0 lack `mastery.lastAdvancedOn`.
 * The backfill sets it to `lastEventOn` for an LU at level ≥ 1 and to null at level 0, and leaves rows that have it.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { verifyJourney } from '../src/services/replay.ts';
import { DAY0, enrol, journeyIdOf, logUnits, middayOf, setup, takeQuiz } from './support/workflow.ts';

const MIGRATION = new URL('../migrations/003_mastery_last_advanced.sql', import.meta.url);

interface Row {
  readonly learning_unit_id: string;
  readonly level: number;
  readonly last_event_on: string | null;
  readonly last_advanced_on: string | null;
  readonly has_key: boolean;
}

describe('migration 003: backfill mastery.lastAdvancedOn (Q-45)', () => {
  it('lastEventOn at level ≥ 1, null at level 0; idempotent; replay then matches when every level-up was on the last event day', async () => {
    const t = await setup();
    try {
      const token = await enrol(t, 'asha');
      assert.equal((await logUnits(t, token, ['lu.alg.hashing', 'lu.alg.binary-search-sorting'])).status, 200);
      t.clock.set(middayOf(1));
      await takeQuiz(t, token, 'primary', 'correct');
      assert.equal((await logUnits(t, token, ['lu.cn.tcp'])).status, 200);

      const pool = t.database.handle.pool;
      const read = async (): Promise<Row[]> =>
        (
          await pool.query<Row>(
            `SELECT learning_unit_id, (state #>> '{mastery,level}')::int AS level, state #>> '{mastery,lastEventOn}' AS last_event_on,
                    state #>> '{mastery,lastAdvancedOn}' AS last_advanced_on, (state -> 'mastery' ? 'lastAdvancedOn') AS has_key
             FROM lu_state ORDER BY learning_unit_id`,
          )
        ).rows;
      const live = await read();
      assert.ok(live.some((r) => r.level >= 1) && live.some((r) => r.level === 0), 'covers both cases');

      // Simulate rows stored before engine 1.2.0, then run the migration's SQL.
      await pool.query(`UPDATE lu_state SET state = state #- '{mastery,lastAdvancedOn}'`);
      assert.ok((await read()).every((r) => !r.has_key));
      const sql = await readFile(MIGRATION, 'utf8');
      await pool.query(sql);
      const backfilled = await read();
      for (const r of backfilled) {
        assert.ok(r.has_key, r.learning_unit_id);
        assert.equal(r.last_advanced_on, r.level >= 1 ? r.last_event_on : null, r.learning_unit_id);
      }
      assert.ok(backfilled.filter((r) => r.level >= 1).every((r) => r.last_event_on !== DAY0));

      await pool.query(sql);
      assert.deepEqual(await read(), backfilled, 'a second run changes nothing');
      // Here every level-up happened on its unit's last event day, so the backfill equals the exact rebuilt value.
      assert.deepEqual((await verifyJourney(t.database.handle.db, await journeyIdOf(t, token))).mismatches, []);
    } finally {
      await t.close();
    }
  });
});
