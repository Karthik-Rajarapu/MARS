// Architecture guards for the deterministic core (TECHNICAL_ARCHITECTURE §3, D-22).
// These read source files, which is test-only behavior. Production code never does.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as api from '../../src/index.js';

// Compiled location: build/test/architecture/ → package root is three levels up.
const PACKAGE_ROOT = new URL('../../../', import.meta.url);
const SRC_ROOT = new URL('src/', PACKAGE_ROOT);

interface SourceFile {
  readonly path: string;
  readonly raw: string;
  /** Source with comments and string/template literals removed. */
  readonly code: string;
}

function stripCommentsAndStrings(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/.*$/gm, ' ')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g, "''");
}

const sourceFiles: readonly SourceFile[] = readdirSync(SRC_ROOT, { recursive: true })
  .map((entry) => entry.replace(/\\/g, '/'))
  .filter((entry) => entry.endsWith('.ts'))
  .sort()
  .map((path) => {
    const raw = readFileSync(new URL(path, SRC_ROOT), 'utf8');
    return { path, raw, code: stripCommentsAndStrings(raw) };
  });

function violations(pattern: RegExp, select: (file: SourceFile) => string = (f) => f.code): string[] {
  return sourceFiles.filter((file) => pattern.test(select(file))).map((file) => file.path);
}

describe('deterministic core purity', () => {
  it('finds the production sources', () => {
    assert.ok(sourceFiles.length >= 8, `found ${sourceFiles.length} files`);
  });

  it('has no system clock or randomness', () => {
    assert.deepEqual(violations(/\bDate\b|\bperformance\b|Math\.random|\bcrypto\b/), []);
  });

  it('has no I/O, network, process, timer or dynamic-code access', () => {
    assert.deepEqual(
      violations(/\bprocess\b|\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(|XMLHttpRequest|WebSocket|\bset(Timeout|Interval|Immediate)\b|\bglobalThis\b|\bconsole\b|\beval\s*\(|new\s+Function\b/),
      [],
    );
  });

  it('imports only relative modules (no runtime dependencies, no node: built-ins)', () => {
    assert.deepEqual(violations(/(?:^|\n)\s*(?:import|export)[^;]*?\bfrom\s+['"](?!\.{1,2}\/)/, (f) => f.raw), []);
  });

  it('contains no AI client or model calls', () => {
    assert.deepEqual(violations(/\b(anthropic|openai|claude|gpt|llm)\b/i), []);
  });

  it('has no module-level mutable state', () => {
    assert.deepEqual(violations(/^(?:export\s+)?(?:let|var)\s/m), []);
  });

  it('keeps model constants inside the ParameterSet (no numeric literals other than 0 and 1 elsewhere)', () => {
    // Allowed homes for other numbers: the ParameterSet itself, calendar arithmetic,
    // the DIF-03 level taxonomy (structural definitions, not tunable model values), and
    // presentation formatting of reason text (percent scale, decimals), which never feeds a model.
    const allowed = new Set(['parameters/parameterSetV1.ts', 'parameters/validate.ts', 'domain/localDate.ts', 'domain/levels.ts', 'explain/format.ts']);
    const offenders: string[] = [];
    for (const file of sourceFiles) {
      if (allowed.has(file.path)) continue;
      for (const match of file.code.matchAll(/(?<![\w.$])(\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?![\w.])/gi)) {
        const literal = match[1] ?? '';
        if (Number(literal) !== 0 && Number(literal) !== 1) offenders.push(`${file.path}: ${literal}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

describe('package boundaries', () => {
  it('has no runtime dependencies and only the approved dev dependencies', () => {
    const manifest = JSON.parse(readFileSync(new URL('package.json', PACKAGE_ROOT), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
    assert.deepEqual(Object.keys(manifest.devDependencies ?? {}).sort(), ['fast-check', 'typescript']);
  });

  it('exposes exactly the intended public API (no accidental internals)', () => {
    assert.deepEqual(Object.keys(api).sort(), [
      'DomainValidationError',
      'PARAMETERS_V1',
      'REASON_CODES',
      'addDays',
      'assertValidParameterSet',
      'attemptId',
      'chapter',
      'chapterId',
      'compareLocalDates',
      'daysBetween',
      'debtItemId',
      'demonstratedRetention',
      'exam',
      'examId',
      'explained',
      'formatLocalDate',
      'freezeRetentionAtExit',
      'fromDayNumber',
      'initialHalfLifeDays',
      'initialRetentionState',
      'isExamLevel',
      'isSameLocalDay',
      'learningUnit',
      'learningUnitId',
      'localDate',
      'parseLocalDate',
      'predictedRecall',
      'question',
      'questionId',
      'questionSource',
      'questionSourceId',
      'quiz',
      'quizAttempt',
      'quizId',
      'reason',
      'renderReasonExplanation',
      'requiredAssessmentId',
      'syllabus',
      'syllabusTopic',
      'syllabusTopicId',
      'toDayNumber',
      'updateRetention',
      'validateParameterSet',
    ]);
  });

  it('exports only frozen data (no mutable global state)', () => {
    const visit = (value: unknown, path: string): void => {
      if (value === null || typeof value !== 'object') return;
      assert.ok(Object.isFrozen(value), `${path} must be frozen`);
      for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`);
    };
    for (const [name, value] of Object.entries(api)) {
      if (typeof value !== 'function') visit(value, name);
    }
  });
});
