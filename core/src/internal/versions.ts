import { DomainValidationError } from '../domain/errors.js';
import type { ParameterSet } from '../parameters/parameterSet.js';

/** The versions that produced a derived value. */
export interface VersionStamp {
  readonly parameterVersion: string;
  readonly modelVersion: string;
}

export function versionStamp(parameters: ParameterSet): VersionStamp {
  return { parameterVersion: parameters.parameterVersion, modelVersion: parameters.modelVersion };
}

/**
 * Derived state may only be advanced with the ParameterSet that produced it.
 * A new model/parameter version recomputes state by replaying evidence (decision C, Q-08).
 */
export function assertSameVersions(stamped: VersionStamp, parameters: ParameterSet): void {
  if (stamped.parameterVersion !== parameters.parameterVersion || stamped.modelVersion !== parameters.modelVersion) {
    throw new DomainValidationError(
      'PARAMETER_VERSION_MISMATCH',
      'Derived state was produced by a different parameter/model version; replay evidence under the new version instead',
      [`state ${stamped.parameterVersion}/${stamped.modelVersion}`, `given ${parameters.parameterVersion}/${parameters.modelVersion}`],
    );
  }
}
