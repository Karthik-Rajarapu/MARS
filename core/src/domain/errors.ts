export type DomainErrorCode =
  | 'INVALID_ID'
  | 'INVALID_LOCAL_DATE'
  | 'INVALID_QUESTION'
  | 'INVALID_SYLLABUS'
  | 'INVALID_LEARNING_UNIT'
  | 'INVALID_QUIZ'
  | 'INVALID_ATTEMPT'
  | 'INVALID_PARAMETER_SET'
  | 'INVALID_REASON'
  | 'INVALID_RETENTION_EVENT'
  | 'PARAMETER_VERSION_MISMATCH';

/** Raised when a fact, identifier or parameter set violates its documented invariants. */
export class DomainValidationError extends Error {
  readonly code: DomainErrorCode;
  readonly details: readonly string[];

  constructor(code: DomainErrorCode, message: string, details: readonly string[] = []) {
    super(message);
    this.name = 'DomainValidationError';
    this.code = code;
    this.details = Object.freeze([...details]);
  }
}
