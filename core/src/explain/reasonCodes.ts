// Machine-readable reason codes (decision records §9) with static English templates.
// `{name}` placeholders are filled from the reason's params. Templates contain no
// logic, and wording never changes a value. The future UI may replace this text.

import { deepFreeze } from '../internal/freeze.js';

export const REASON_TEMPLATES = deepFreeze({
  // D-01 retention
  RET_FIRST_EVIDENCE: 'First evidence for this learning unit: {accuracy|percent}% recalled.',
  RET_STRENGTHENED: 'Strong recall ({accuracy|percent}%): memory now lasts longer (half-life {previousHalfLifeDays|days} → {halfLifeDays|days} days).',
  RET_STRENGTHENED_AFTER_DELAY: 'Recalled well after {elapsedDays} days: extra strengthening.',
  RET_EARLY_REVIEW_REDUCED_GAIN: 'Reviewed early: smaller strengthening.',
  RET_HELD: 'Recall on target: memory strength unchanged.',
  RET_WEAKENED: 'Recall ({accuracy|percent}%) was below target: reviewing sooner.',
  RET_SAME_DAY_NO_GROWTH: 'Same-day practice counts as evidence but does not lengthen intervals.',
  RET_HALF_LIFE_CAPPED: 'Memory half-life capped at {halfLifeDays|days} days.',
  RET_HALF_LIFE_FLOORED: 'Memory half-life floored at {halfLifeDays|days} days.',
  RET_FROZEN_EXITED: 'Locked in: not automatically reviewed.',
  RET_MANUAL_REVISION_EVIDENCE: 'Manual revision updated a locked-in learning unit.',

  // D-02 scheduling
  SCH_FIRST_REVIEW_DAY1: 'First check tomorrow (Day 1).',
  SCH_LADDER_STEP: 'Step {stage} of the revision ladder: next review in {intervalDays} days.',
  SCH_ADAPTIVE_LONGER: 'Your recall ({accuracyPercent}%) moved the next review later than the standard schedule ({rawIntervalDays} → {intervalDays} days).',
  SCH_ADAPTIVE_SHORTER: 'Your recall ({accuracyPercent}%) moved the next review earlier than the standard schedule ({rawIntervalDays} → {intervalDays} days).',
  SCH_LADDER_RESET: 'Below the completion threshold: restarting the revision ladder.',
  SCH_RECOVERY_NEXT_DAY: 'We will check this again tomorrow.',
  SCH_CONFIDENCE_MISMATCH: 'Your confidence was higher than your result: reviewing a bit sooner.',
  SCH_DELAY_SHIFTED: 'Reviewed {delayDays} days late: later reviews shift accordingly.',
  SCH_DAY0_KEEPS_DAY1: "Today's quiz counts; the Day-1 check still happens tomorrow.",
  SCH_SAME_DAY_ONLY_SHORTEN: 'Extra practice today can bring reviews forward, not push them back.',
  SCH_CALIBRATION_CHECKPOINT: 'Reference checkpoint Day {checkpointDay}: next review no later than Day {checkpointDay} (adaptive schedule suggested {suggestedIntervalDays} days).',
  SCH_EXIT_CONFIRMATION: 'At exam level: one check on Day {minCycleDays} can lock this in.',
  SCH_RELEARN_LOGGED: 'New learning logged: we will verify it tomorrow.',
  SCH_INTERVAL_CAPPED: 'Interval capped at {intervalDays} days.',
  SCH_OVERDUE: '{overdueDays} days overdue.',
  SCH_BEYOND_ATTEMPT_DATE: 'The next review falls after the exam attempt date.',

  // D-03 mastery
  MAS_LEVEL_ATTAINED: 'Level {level} reached: {answerCount} answers, {accuracyPercent}% adjusted accuracy.',
  MAS_ADVANCEMENT_CAPPED: 'Your results meet Level {qualifiedLevel}; levels advance one step per assessment, now Level {level}.',
  MAS_NEEDS_MORE_EVIDENCE: '{remaining} more Level-{level} answers needed.',
  MAS_NEEDS_SECOND_DAY: 'Exam-level results need confirming on another day.',
  MAS_RETENTION_GATE: 'Retention ({retentionPercent}%) must reach {thresholdPercent}% before moving up.',
  MAS_REGRESSED: 'Recent results dropped below {thresholdPercent}%: back to Level {level}.',
  MAS_EXAM_EQUIVALENT_USED: 'Not enough unseen official PYQs: exam-level practice questions were used (not PYQs).',
  MAS_L4_CLEARED: 'Level 4 cleared.',
  MAS_EXIT_WAITING_DAY21: 'Level 4 cleared: one successful exam-level check on or after Day {minCycleDays} will lock this in.',
  MAS_EXITED: 'Locked in. MARS will not quiz you on this again unless you choose to.',
  MAS_CONTENT_GAP_NO_EXAM_LEVEL: 'Content gap: no exam-level questions exist for this learning unit.',

  // D-04 readiness
  RDY_UPDATED_FROM_QUIZ: 'Updated from your latest assessment.',
  RDY_CHAPTER_UP: '{chapter}: {previousPercent}% → {percent}%.',
  RDY_CHAPTER_DOWN: '{chapter}: {previousPercent}% → {percent}%.',
  RDY_COVERAGE_GAINED: 'Coverage of {chapter} rose from {previousPercent}% to {percent}%.',
  RDY_MAIN_WEAKNESS: 'Main weakness: {topic}.',
  RDY_NEEDS_MORE_EVIDENCE: '{topic}: {remaining} more answers for full credit.',
  RDY_NEW_LU_ASSESSED: 'You have started proving new material; it counts in full after a few more answers.',
  RDY_PYQ_UNAVAILABLE: 'No official PYQs exist for {topic}: exam-level weight used instead.',
  RDY_EXAM_LEVEL_UNAVAILABLE: 'No exam-level questions exist for {topic}: its weight was redistributed.',
  RDY_SYLLABUS_CHANGE: 'The official syllabus changed: readiness recalculated.',
  RDY_NOT_YET_ASSESSED: 'Take a quiz to see your readiness here.',
  RDY_MODEL_VERSION_RECOMPUTE: 'Readiness recalculated from your existing results under an updated model ({previousVersion} → {version}).',
  RDY_IMPORTANCE_UPDATED: 'Updated exam weighting from new past-paper data is now reflected.',
  RDY_BANK_AVAILABILITY_CHANGED: 'New exam-level questions are available for {topic}; its readiness now includes them.',

  // D-05 chapter importance (internal / operations)
  IMP_BASIS_OFFICIAL_PYQ: 'Importance averages official weightage and past-paper distribution.',
  IMP_OFFICIAL_INCOMPLETE: 'Official weightage does not cover every chapter: treated as unavailable.',
  IMP_BASIS_OFFICIAL_ONLY_PYQ_INSUFFICIENT: 'Past-paper data is insufficient ({qualifyingYears} qualifying papers): official weightage used.',
  IMP_BASIS_PYQ_ONLY_FLOOR_APPLIED: 'No official weightage: past-paper distribution used with a minimum share per chapter.',
  IMP_BASIS_UNIFORM: 'No official weightage or sufficient past-paper data: equal weights.',
  IMP_SECTION_EQUAL_SPLIT: 'Section weightage split equally among its chapters.',
  IMP_NEW_CHAPTER_NEUTRAL_PYQ: 'Chapter too new for past-paper history: neutral past-paper share.',
  IMP_RANGE_MIDPOINT: 'Official weightage range: midpoint used.',
  IMP_YEAR_EXCLUDED_LOW_MAPPING: 'Past paper {year} excluded: too little maps to the current syllabus.',
  IMP_ZERO_OFFICIAL_FLAGGED: 'Official weightage is zero for this chapter: flagged for review.',
  IMP_RECOMPUTED_EXAM_MODEL_CHANGE: 'Importance recomputed after an exam catalog update.',
} as const);

export type ReasonCode = keyof typeof REASON_TEMPLATES;

export const REASON_CODES: readonly ReasonCode[] = Object.freeze(Object.keys(REASON_TEMPLATES) as ReasonCode[]);
