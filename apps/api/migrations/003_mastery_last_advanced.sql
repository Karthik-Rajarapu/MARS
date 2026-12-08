-- 003: Q-45, at most one mastery level per LU per local day (D-03 §3.3, engine 1.2.0).
-- MasteryState gains `lastAdvancedOn`: the local date of the LU's most recent level advancement in this cycle, or null.
-- lu_state.state is jsonb, so no column changes. Rows written before engine 1.2.0 lack the key; the core rejects a
-- state without it. Backfill: `lastEventOn` for an LU at level >= 1, null at level 0. The exact date of an earlier
-- advancement is not stored, so this can withhold at most one advancement on the day of the last event, and never
-- allows two in one day. Replay rebuilds the exact value from facts (see FOUNDATION_AUDIT, replay before engine 1.1.0).
UPDATE lu_state
SET state = jsonb_set(
  state,
  '{mastery,lastAdvancedOn}',
  CASE WHEN (state #>> '{mastery,level}')::int >= 1 THEN state #> '{mastery,lastEventOn}' ELSE 'null'::jsonb END
)
WHERE NOT (state -> 'mastery' ? 'lastAdvancedOn');
