// The versioned ParameterSet: every tunable number used by the deterministic core.
// Values live in parameterSetV1.ts. No model constant may appear anywhere else.

import type { QuestionLevel } from '../domain/levels.js';

export interface ParameterSet {
  /** Identifies these parameter values. Changing any value requires a new version. */
  readonly parameterVersion: string;
  /**
   * Identifies the model formulas (decision records as amended). Changing a formula
   * requires a new version. Either version changing triggers `model_version_change`
   * (decision C).
   */
  readonly modelVersion: string;
  readonly completion: CompletionParameters;
  readonly evidence: EvidenceParameters;
  readonly retention: RetentionParameters;
  readonly scheduling: SchedulingParameters;
  readonly mastery: MasteryParameters;
  readonly exit: ExitParameters;
  readonly readiness: ReadinessParameters;
  readonly importance: ImportanceParameters;
  readonly debt: DebtParameters;
}

export interface CompletionParameters {
  /** CMP-02: an attempt qualifies at or above this score. Also the D-02 raw-ladder pass line. */
  readonly qualifyingScore: number;
}

export interface EvidenceParameters {
  /** D-03 BASELINE_EVIDENCE_WEIGHT (also used by D-04 windows). */
  readonly baselineWeight: number;
  /** D-03 SRC_EXAM_EQUIV: weight of a trusted exam-equivalent L3/L4 response (an official PYQ weighs 1). */
  readonly examEquivalentWeight: number;
}

export interface RetentionParameters {
  /** D-01 R_TARGET: recall probability at which a review is due, and the H hold point. */
  readonly targetRecall: number;
  /** D-01 G_MAX. */
  readonly maxGrowth: number;
  /** D-01 G_MIN. */
  readonly minGrowth: number;
  /** D-01 B_MIN. */
  readonly minSpacingFactor: number;
  /** D-01 B_MAX. */
  readonly maxSpacingFactor: number;
  /** D-01 K_PRIOR. */
  readonly priorPseudoCount: number;
  /** D-01 κ (WRONG_HARD_DISCOUNT). */
  readonly wrongHardDiscount: number;
  /** D-01 H_MIN. */
  readonly minHalfLifeDays: number;
  /** D-01 H_MAX. */
  readonly maxHalfLifeDays: number;
  /** D-01 §4: difficulty used when a question has none. */
  readonly defaultDifficulty: number;
}

export interface SchedulingParameters {
  /** D-02 W_RAW. */
  readonly rawWeight: number;
  /** D-02 W_ADAPT. */
  readonly adaptiveWeight: number;
  /** SCH-01 / D-02 CHECKPOINT_DAYS: the reference ladder. GAPS are its successive differences. */
  readonly checkpointDays: readonly number[];
  /** D-02 R_TARGET_OVERCONF. */
  readonly overconfidentTargetRecall: number;
  /** D-02 CONF_GAP. */
  readonly confidenceGap: number;
  /** D-02 C5 floor. */
  readonly minIntervalDays: number;
  /** D-02 C5 ceiling (I_MAX). */
  readonly maxIntervalDays: number;
  /** D-02 C4: interval after LU accuracy below the qualifying score. */
  readonly recoveryIntervalDays: number;
  /** D-02 C5a / SCH-07 (decision A): checkpoints are hard ceilings during the first cycle. */
  readonly calibrationMode: boolean;
}

export interface MasteryParameters {
  /** D-03 θ: attainment accuracy and retention gate. */
  readonly proficiencyThreshold: number;
  /** D-03 θ_REGRESS. */
  readonly regressionThreshold: number;
  /** D-03 N_WINDOW. */
  readonly windowSize: number;
  /** D-03 N_MIN per level. */
  readonly minEvidenceByLevel: Readonly<Record<QuestionLevel, number>>;
  /** D-03 A4: distinct days with correct answers required at exam levels. */
  readonly examLevelDistinctDays: number;
  /** D-03 smoothing: phantom correct responses in acc = (Σv·c + a) / (V + a + b). */
  readonly smoothingPriorCorrect: number;
  /** D-03 smoothing: phantom incorrect responses. */
  readonly smoothingPriorIncorrect: number;
}

export interface ExitParameters {
  /** EXIT-01 / D-02 MIN_CYCLE_DAYS. */
  readonly minCycleDays: number;
}

export interface ReadinessParameters {
  /** D-04 w_R, w_M, w_P, w_X, w_A. */
  readonly componentWeights: {
    readonly retention: number;
    readonly mastery: number;
    readonly pyq: number;
    readonly examLevel: number;
    readonly accuracy: number;
  };
  /** D-04 N_FULL. */
  readonly fullCreditEvidence: number;
  /** D-04 window sizes (responses). */
  readonly windows: {
    readonly accuracy: number;
    readonly pyq: number;
    readonly examLevel: number;
  };
}

export interface ImportanceParameters {
  /** D-05 combination: product-fixed mean of the two signals. */
  readonly signalWeights: {
    readonly official: number;
    readonly pyq: number;
  };
  /** D-05 PYQ_MIN_YEARS. */
  readonly pyqMinYears: number;
  /** D-05 PYQ_YEARS_WINDOW. */
  readonly pyqYearsWindow: number;
  /** D-05 MAPPING_MIN. */
  readonly mappingMin: number;
  /** D-05 FLOOR = floorShareOfUniform / N. */
  readonly floorShareOfUniform: number;
  /** D-05 PYQ_TOPIC_MIN_QUESTIONS. */
  readonly topicMinPyqQuestions: number;
}

export interface DebtParameters {
  /** DEBT-04 DEBT_LOCK_THRESHOLD. */
  readonly lockThreshold: number;
}
