// D-01 §3 step 4: growth factor G and spacing factor B.

import { clamp } from '../internal/checks.js';
import type { RetentionParameters } from '../parameters/parameterSet.js';

export interface Growth {
  readonly growthFactor: number;
  /** B, or null when not used (same local day, or recall below target). */
  readonly spacingFactor: number | null;
}

export function growthFactor(
  accuracy: number,
  elapsedDays: number,
  scheduledIntervalDays: number,
  retention: RetentionParameters,
): Growth {
  if (accuracy >= retention.targetRecall) {
    // Same local day: massed practice, no long-term gain.
    if (elapsedDays === 0) return { growthFactor: 1, spacingFactor: null };
    const spacingFactor = clamp(elapsedDays / scheduledIntervalDays, retention.minSpacingFactor, retention.maxSpacingFactor);
    const gainShare = (accuracy - retention.targetRecall) / (1 - retention.targetRecall);
    return { growthFactor: 1 + (retention.maxGrowth - 1) * gainShare * spacingFactor, spacingFactor };
  }
  return { growthFactor: Math.max(retention.minGrowth, accuracy / retention.targetRecall), spacingFactor: null };
}

/** H′ = clamp(H × G, H_MIN, H_MAX). */
export function nextHalfLife(halfLifeDays: number, factor: number, retention: RetentionParameters): number {
  return clamp(halfLifeDays * factor, retention.minHalfLifeDays, retention.maxHalfLifeDays);
}
