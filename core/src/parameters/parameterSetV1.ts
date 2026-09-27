// PARAMETERS_V1: exactly the values defined by the decision records (as amended
// through 2026-09-27). Rationale for each value lives in the cited record's §13.

import { deepFreeze } from '../internal/freeze.js';
import type { ParameterSet } from './parameterSet.js';

export const PARAMETERS_V1: ParameterSet = deepFreeze({
  parameterVersion: 'params-v1',
  modelVersion: 'model-v1', // D-01…D-05 as amended through 2026-09-27

  completion: {
    qualifyingScore: 0.35, // CMP-02
  },

  evidence: {
    baselineWeight: 0.5, // D-03 BASELINE_EVIDENCE_WEIGHT
    examEquivalentWeight: 0.8, // D-03 SRC_EXAM_EQUIV
  },

  retention: {
    targetRecall: 0.8, // D-01 R_TARGET
    maxGrowth: 3, // D-01 G_MAX
    minGrowth: 0.5, // D-01 G_MIN
    minSpacingFactor: 0.5, // D-01 B_MIN
    maxSpacingFactor: 1.5, // D-01 B_MAX
    priorPseudoCount: 2, // D-01 K_PRIOR
    wrongHardDiscount: 0.5, // D-01 κ
    minHalfLifeDays: 1, // D-01 H_MIN
    maxHalfLifeDays: 365, // D-01 H_MAX
    defaultDifficulty: 0.5, // D-01 §4
  },

  scheduling: {
    rawWeight: 0.3, // D-02 W_RAW (product-fixed)
    adaptiveWeight: 0.7, // D-02 W_ADAPT (product-fixed)
    checkpointDays: [1, 3, 7, 21], // D-02 CHECKPOINT_DAYS (SCH-01)
    overconfidentTargetRecall: 0.85, // D-02 R_TARGET_OVERCONF
    confidenceGap: 0.25, // D-02 CONF_GAP
    minIntervalDays: 1, // D-02 C5
    maxIntervalDays: 60, // D-02 I_MAX
    recoveryIntervalDays: 1, // D-02 C4
    calibrationMode: true, // D-02 CALIBRATION_MODE (decision A)
  },

  mastery: {
    proficiencyThreshold: 0.7, // D-03 θ
    regressionThreshold: 0.5, // D-03 θ_REGRESS
    windowSize: 6, // D-03 N_WINDOW
    minEvidenceByLevel: { 1: 2, 2: 2, 3: 3, 4: 3 }, // D-03 N_MIN
    examLevelDistinctDays: 2, // D-03 A4
    smoothingPriorCorrect: 1, // D-03 §3.3 (+1 in the numerator)
    smoothingPriorIncorrect: 1, // D-03 §3.3 (+2 in the denominator)
  },

  exit: {
    minCycleDays: 21, // EXIT-01, D-02 MIN_CYCLE_DAYS
  },

  readiness: {
    componentWeights: {
      retention: 0.3, // D-04 w_R
      mastery: 0.25, // D-04 w_M
      pyq: 0.2, // D-04 w_P
      examLevel: 0.15, // D-04 w_X
      accuracy: 0.1, // D-04 w_A
    },
    fullCreditEvidence: 3, // D-04 N_FULL
    windows: {
      accuracy: 10, // D-04 A window
      pyq: 6, // D-04 P window
      examLevel: 6, // D-04 X window
    },
  },

  importance: {
    signalWeights: { official: 0.5, pyq: 0.5 }, // D-05 combination (product-fixed mean)
    pyqMinYears: 3, // D-05 PYQ_MIN_YEARS
    pyqYearsWindow: 10, // D-05 PYQ_YEARS_WINDOW
    mappingMin: 0.8, // D-05 MAPPING_MIN
    floorShareOfUniform: 0.5, // D-05 FLOOR = 0.5 / N
    topicMinPyqQuestions: 10, // D-05 PYQ_TOPIC_MIN_QUESTIONS
  },

  debt: {
    lockThreshold: 3, // DEBT-04
  },
});
