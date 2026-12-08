/**
 * Model/engine version of the deterministic core (TECHNICAL_ARCHITECTURE §3.3; post-milestone audit F7).
 *
 * Every derived record stores two versions, and they are different concepts:
 * - `parameterSetVersion` (ParameterSet.version) names the **numbers**: thresholds, weights, ladders.
 * - `engineVersion` (this constant) names the **rules and formulas** that turn facts and parameters into
 *   derived state: D-01…D-05, D-23, CMP and DEBT as implemented here.
 *
 * Bump ENGINE_VERSION in the same change as any change to derived results for the same facts and
 * parameters. The golden replay fixtures record the version they were produced with, so an unbumped
 * behavior change fails the replay tests. A version change is applied to stored state through the
 * `model_version_change` trigger (decision C, D-04 §3.6).
 *
 * History:
 * - 1.0.0 (2026-10-11): first versioned engine. D-01…D-05 (Milestones 1A–1D) plus post-milestone
 *   hardening: D-23 exit transition and re-entry, persisted I_sched, CMP scoring, revision debt and
 *   runtime date validation.
 * - 1.1.0 (2026-12-08): D-03 rule A4 removed (audit Q-43). L3 and L4 no longer need correct answers on
 *   two distinct days; `MAS_NEEDS_SECOND_DAY` is no longer emitted. Parameter set v2.
 * - 1.2.0 (2026-12-08): at most one mastery level per LU per local day (audit Q-45). MasteryState gains
 *   `lastAdvancedOn`; a qualifying event on a day the LU already advanced emits MAS_ADVANCEMENT_CAPPED instead.
 */
export const ENGINE_VERSION = '1.2.0';
