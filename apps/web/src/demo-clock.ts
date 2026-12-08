/** The dev-only demo clock's show/hide rule (A-01). Pure, tested with node:test. */
import type { PublicConfig } from '@mars/contracts';

/** Shown only when the server reports the demo clock enabled; never in production, whatever the flag says. */
export function shouldShowDemoClock(config: Pick<PublicConfig, 'demoClock' | 'environment'> | null): boolean {
  return config !== null && config.demoClock === true && config.environment !== 'production';
}
