/**
 * Recursively freezes a plain data structure and returns it.
 * Used by every constructor so domain facts and parameters are immutable at runtime,
 * not only at the type level.
 */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
