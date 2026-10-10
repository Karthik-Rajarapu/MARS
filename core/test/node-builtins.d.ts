/**
 * Minimal type declarations for the Node built-ins used by the tests.
 * D-22 limits dev dependencies to `typescript` and `fast-check`, so `@types/node` is not
 * installed. Only the members the tests actually call are declared.
 */
declare module 'node:test' {
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  type ErrorMatcher = RegExp | ((error: unknown) => boolean) | (new (...args: never[]) => Error);

  interface StrictAssert {
    (value: unknown, message?: string): asserts value;
    ok(value: unknown, message?: string): asserts value;
    equal<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual<T>(actual: unknown, expected: T, message?: string): asserts actual is T;
    notDeepEqual(actual: unknown, expected: unknown, message?: string): void;
    throws(fn: () => unknown, error?: ErrorMatcher, message?: string): void;
    fail(message?: string): never;
  }

  const assert: StrictAssert;
  export default assert;
}
