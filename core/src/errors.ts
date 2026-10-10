/**
 * Errors raised by the deterministic core.
 *
 * The core never substitutes a fallback value for bad input: it rejects it.
 */

/** An input violates the documented domain of a core function. */
export class InvalidInputError extends Error {
  override readonly name = 'InvalidInputError';
}
