/**
 * Errors raised by the deterministic core.
 *
 * The core never substitutes a fallback value for bad input: it rejects it.
 */

/** An input violates the documented domain of a core function. */
export class InvalidInputError extends Error {
  override readonly name: string = 'InvalidInputError';
}

/** Catalog invariants whose violation makes a catalog unusable (DOMAIN_MODEL, audit Q-15/Q-19). */
export type CatalogErrorCode = 'CATALOG_CHAPTER_WITHOUT_TOPICS';

/** The catalog violates a domain invariant; no weights are computed from it (D-05 §5, D-04 §5). */
export class InvalidCatalogError extends InvalidInputError {
  override readonly name: string = 'InvalidCatalogError';
  readonly code: CatalogErrorCode;

  constructor(code: CatalogErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
