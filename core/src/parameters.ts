/**
 * Versioned parameter set (TECHNICAL_ARCHITECTURE §3.3). Thresholds, weights and limits
 * live here, never as magic numbers in model code. Every derived result reports the
 * version of the set that produced it.
 *
 * Values: D-01 §13 (retention), D-02 §13 (intervals), D-03 §13 (mastery), D-04 §13 (readiness),
 * D-05 §13 (importance). All are provisional until
 * calibrated (D-01 §14); changing any value is a new version.
 *
 * History:
 * - v1: the first set.
 * - v2 (2026-12-08): `mastery.examLevelDistinctDays` removed with D-03 rule A4 (audit Q-43).
 */

export interface RetentionParameters {
  /** R_TARGET: recall probability at which a review is due; the hold point for H. */
  readonly recallTarget: number;
  /** G_MAX: growth factor at p = 1 with on-time spacing. */
  readonly growthMax: number;
  /** G_MIN: the most H can shrink in one event. */
  readonly growthMin: number;
  /** B_MIN, B_MAX: spacing-factor bounds. */
  readonly spacingMin: number;
  readonly spacingMax: number;
  /** K_PRIOR: weight of previous demonstrated retention, in responses. */
  readonly priorPseudoCount: number;
  /** κ (WRONG_HARD_DISCOUNT): wrong-answer discount at maximum difficulty. */
  readonly wrongHardDiscount: number;
  /** H_MIN, H_MAX in days. */
  readonly halfLifeMinDays: number;
  readonly halfLifeMaxDays: number;
  /** Difficulty used when a question has none (D-01 §4). */
  readonly missingDifficulty: number;
}

/** Assessment completion (CMP-01…05). */
export interface AssessmentParameters {
  /** QUALIFYING_SCORE: a submitted attempt with score ≥ this qualifies (CMP-02). Completion, not mastery (CMP-04). */
  readonly qualifyingScore: number;
}

/** Revision debt (DEBT-01…09). */
export interface DebtParameters {
  /** DEBT_LOCK_THRESHOLD: the lock engages on the increment that makes the outstanding count ≥ this (DEBT-04). */
  readonly lockThreshold: number;
}

export interface IntervalParameters {
  /** GAPS: ladder gaps between Day 0, 1, 3, 7, 21, indexed by stage 0..3. */
  readonly ladderGapsDays: readonly [number, number, number, number];
  /** W_RAW / W_ADAPT: product-fixed 30/70 blend (SCH-02). */
  readonly weightRaw: number;
  readonly weightAdaptive: number;
  /** R_TARGET_OVERCONF: stricter recall target when overconfident. */
  readonly overconfidentRecallTarget: number;
  /** CONF_GAP: confidence − p at or above which the student is overconfident. */
  readonly confidenceGap: number;
  /** C5 floor and I_MAX ceiling, in days. */
  readonly intervalMinDays: number;
  readonly intervalMaxDays: number;
  /** MIN_CYCLE_DAYS: Day-21 minimum (EXIT-01), used by C6. */
  readonly minCycleDays: number;
  /** CHECKPOINT_DAYS: the official reference ladder. */
  readonly checkpointDays: readonly number[];
  /** CALIBRATION_MODE (decision A): checkpoints act as ceilings. */
  readonly calibrationMode: boolean;
}

export interface MasteryParameters {
  /** θ: attainment bar for smoothed accuracy (A2) and the retention gate (A3). */
  readonly attainThreshold: number;
  /** θ_REGRESS: below this a window or D regresses a level (hysteresis gap 0.20). */
  readonly regressThreshold: number;
  /** N_WINDOW: most recent first-time responses kept per level. */
  readonly windowSize: number;
  /** N_MIN for L1..L4 (A1). */
  readonly minWeightedEvidence: readonly [number, number, number, number];
  /** SRC_EXAM_EQUIV: weight of a trusted exam-equivalent question at L3/L4. */
  readonly examEquivalentWeight: number;
  /** BASELINE_EVIDENCE_WEIGHT (BASE-02). */
  readonly baselineEvidenceWeight: number;
}

export interface ImportanceParameters {
  /** PYQ_MIN_YEARS: distinct qualifying exam years for PYQ sufficiency and for observability (Q-14, Q-18). */
  readonly pyqMinYears: number;
  /** PYQ_YEARS_WINDOW: the most recent distinct qualifying exam years used (Q-18). */
  readonly pyqYearsWindow: number;
  /** MAPPING_MIN: a paper qualifies when this share of its marks maps to the current syllabus. */
  readonly mappingMin: number;
  /** FLOOR = floorFractionOfUniform / N on a PYQ-only basis (half an equal share). */
  readonly floorFractionOfUniform: number;
  /** PYQ_TOPIC_MIN_QUESTIONS: mapped PYQ questions in the chapter needed for topic-level PYQ sufficiency. */
  readonly topicMinQuestions: number;
}

/** Topic-quality component weights (D-04 §3.3). They sum to 1. */
export interface ReadinessComponentWeights {
  readonly retention: number;
  readonly mastery: number;
  readonly pyq: number;
  readonly examLevel: number;
  readonly accuracy: number;
}

export interface ReadinessParameters {
  /** w_R, w_M, w_P, w_X, w_A before structural redistribution. */
  readonly componentWeights: ReadinessComponentWeights;
  /** N_FULL: evidence weight needed for full credit (φ). */
  readonly fullEvidence: number;
  /** Windows for A / P / X, in responses. */
  readonly accuracyWindow: number;
  readonly pyqWindow: number;
  readonly examLevelWindow: number;
}

export interface ParameterSet {
  readonly version: string;
  /** QUALIFYING_SCORE is also D-02's raw-ladder pass line (D-02 §3.1, §13): one value, one place. */
  readonly assessment: AssessmentParameters;
  readonly debt: DebtParameters;
  readonly retention: RetentionParameters;
  readonly interval: IntervalParameters;
  readonly mastery: MasteryParameters;
  readonly importance: ImportanceParameters;
  readonly readiness: ReadinessParameters;
}

/** The current parameter set (D-01…D-05 §13). v2: no distinct-days parameter (Q-43). */
export const PARAMETER_SET_V2: ParameterSet = {
  version: 'v2',
  // TECHNICAL_ARCHITECTURE §3 registry: QUALIFYING_SCORE (CMP-02), DEBT_LOCK_THRESHOLD (DEBT-04).
  assessment: { qualifyingScore: 0.35 },
  debt: { lockThreshold: 3 },
  retention: {
    recallTarget: 0.8,
    growthMax: 3,
    growthMin: 0.5,
    spacingMin: 0.5,
    spacingMax: 1.5,
    priorPseudoCount: 2,
    wrongHardDiscount: 0.5,
    halfLifeMinDays: 1,
    halfLifeMaxDays: 365,
    missingDifficulty: 0.5,
  },
  interval: {
    ladderGapsDays: [1, 2, 4, 14],
    weightRaw: 0.3,
    weightAdaptive: 0.7,
    overconfidentRecallTarget: 0.85,
    confidenceGap: 0.25,
    intervalMinDays: 1,
    intervalMaxDays: 60,
    minCycleDays: 21,
    checkpointDays: [1, 3, 7, 21],
    calibrationMode: true,
  },
  // D-03 §13. The Day-21 minimum for exit (E2) reuses interval.minCycleDays.
  mastery: {
    attainThreshold: 0.7,
    regressThreshold: 0.5,
    windowSize: 6,
    minWeightedEvidence: [2, 2, 3, 3],
    examEquivalentWeight: 0.8,
    baselineEvidenceWeight: 0.5,
  },
  // D-05 §13. The official/PYQ combination is a fixed mean (product rule), not a parameter.
  importance: {
    pyqMinYears: 3,
    pyqYearsWindow: 10,
    mappingMin: 0.8,
    floorFractionOfUniform: 0.5,
    topicMinQuestions: 10,
  },
  // D-04 §13. Exam-equivalent (0.8) and baseline (0.5) weights are reused from `mastery`.
  readiness: {
    componentWeights: { retention: 0.3, mastery: 0.25, pyq: 0.2, examLevel: 0.15, accuracy: 0.1 },
    fullEvidence: 3,
    accuracyWindow: 10,
    pyqWindow: 6,
    examLevelWindow: 6,
  },
};
