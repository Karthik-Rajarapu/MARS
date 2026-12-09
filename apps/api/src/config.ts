/**
 * Environment configuration (D-09). Read once at startup, validated, and never logged as a whole:
 * the database URL and DSNs are secrets.
 */
export type Environment = 'development' | 'test' | 'production';

export type AuthConfig =
  | { readonly mode: 'dev' }
  | {
      readonly mode: 'oidc';
      readonly issuer: string;
      readonly audience: string;
      readonly clientId: string;
      readonly scope: string;
      readonly jwksUrl: string | null;
    };

export interface Config {
  readonly environment: Environment;
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
  readonly dbPoolMax: number;
  readonly logLevel: string;
  readonly auth: AuthConfig;
  readonly webDistDir: string | null;
  readonly sentryDsn: string | null;
  readonly release: string;
  /** Number of reverse-proxy hops whose X-Forwarded-For entries are trusted (0 = none). */
  readonly trustProxy: number;
  /** Dev-only demo clock (DEMO_CLOCK=enabled): true only outside production with AUTH_MODE=dev. */
  readonly demoClock: boolean;
  /** Q-41 log suggestions: keyword matcher only, or Gemini with the keyword matcher as fallback. */
  readonly suggest: SuggestConfig;
}

export type SuggestConfig =
  | { readonly mode: 'off' }
  | {
      readonly mode: 'gemini';
      /** A secret: never logged, never put in an error message or a URL. */
      readonly apiKey: string;
      readonly model: string;
      readonly timeoutMs: number;
    };

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

type Env = Readonly<Record<string, string | undefined>>;

function required(env: Env, key: string): string {
  const value = env[key]?.trim();
  if (value === undefined || value === '') throw new ConfigError(`Missing required environment variable ${key}`);
  return value;
}

function optional(env: Env, key: string): string | null {
  const value = env[key]?.trim();
  return value === undefined || value === '' ? null : value;
}

function integer(env: Env, key: string, fallback: number, min: number, max: number): number {
  const raw = optional(env, key);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new ConfigError(`${key} must be an integer in [${min}, ${max}]`);
  return value;
}

/**
 * TRUST_PROXY is a hop count, never a boolean: trusting every proxy lets a client spoof its address through
 * X-Forwarded-For and evade per-IP rate limits. Cloud Run has one trusted hop in front of the service.
 */
function hopCount(env: Env, environment: Environment): number {
  const raw = optional(env, 'TRUST_PROXY');
  if (raw === null) {
    // Production must state its proxy topology: no default can be right for every deployment.
    if (environment === 'production') {
      throw new ConfigError('TRUST_PROXY is required in production: set it to the number of trusted proxy hops in front of the service (1 on Cloud Run)');
    }
    return 0;
  }
  if (!/^\d{1,2}$/.test(raw) || Number(raw) > 10) {
    throw new ConfigError('TRUST_PROXY must be a hop count: an integer from 0 to 10 (the number of proxies in front of MARS), not true/false');
  }
  return Number(raw);
}

/**
 * Q-41 Gemini layer. Off unless SUGGEST_LLM=gemini, which needs a key and an explicit model (no default model name).
 * Refused in production: sending student text to Google waits on the D-18 privacy decision.
 */
function suggestConfig(env: Env, environment: Environment): SuggestConfig {
  const mode = optional(env, 'SUGGEST_LLM') ?? 'off';
  if (mode !== 'off' && mode !== 'gemini') throw new ConfigError('SUGGEST_LLM must be off or gemini');
  if (mode === 'off') return { mode: 'off' };
  if (environment === 'production') throw new ConfigError('SUGGEST_LLM=gemini is not allowed when NODE_ENV=production: D-18 privacy is undecided');
  const model = required(env, 'GEMINI_MODEL');
  if (!/^[A-Za-z0-9._-]+$/.test(model)) throw new ConfigError('GEMINI_MODEL must be a model id such as the one in Google\'s model list (letters, digits, ".", "_", "-")');
  return { mode: 'gemini', apiKey: required(env, 'GEMINI_API_KEY'), model, timeoutMs: integer(env, 'SUGGEST_LLM_TIMEOUT_MS', 3000, 100, 30_000) };
}

export function loadConfig(env: Env): Config {
  // Fail closed: an unset NODE_ENV must never quietly select development behaviour (D-18).
  const environment = required(env, 'NODE_ENV') as Environment;
  if (!['development', 'test', 'production'].includes(environment)) throw new ConfigError(`NODE_ENV must be development, test or production`);

  // OIDC everywhere unless dev sign-in is asked for explicitly; it is still refused in production (D-18).
  const mode = optional(env, 'AUTH_MODE') ?? 'oidc';

  // The demo clock moves "today" for stage demos. Never in production, whatever else is set; checked first so
  // the error names it. It also needs dev sign-in, and any value other than `enabled` is refused, not ignored.
  const demoClockRaw = optional(env, 'DEMO_CLOCK');
  if (demoClockRaw !== null && demoClockRaw !== 'enabled') throw new ConfigError('DEMO_CLOCK must be unset or "enabled"');
  const demoClock = demoClockRaw === 'enabled';
  if (demoClock && environment === 'production') throw new ConfigError('DEMO_CLOCK=enabled is not allowed when NODE_ENV=production');
  if (demoClock && mode !== 'dev') throw new ConfigError('DEMO_CLOCK=enabled requires AUTH_MODE=dev');
  let auth: AuthConfig;
  if (mode === 'dev') {
    // D-18: the local token issuer exists only outside production.
    if (environment === 'production') throw new ConfigError('AUTH_MODE=dev is not allowed when NODE_ENV=production');
    auth = { mode: 'dev' };
  } else if (mode === 'oidc') {
    const issuer = required(env, 'OIDC_ISSUER');
    if (!/^https:\/\//.test(issuer) && environment === 'production') throw new ConfigError('OIDC_ISSUER must be an https URL in production');
    auth = {
      mode: 'oidc',
      issuer,
      audience: required(env, 'OIDC_AUDIENCE'),
      clientId: required(env, 'OIDC_CLIENT_ID'),
      scope: optional(env, 'OIDC_SCOPE') ?? 'openid profile',
      jwksUrl: optional(env, 'OIDC_JWKS_URL'),
    };
  } else {
    throw new ConfigError('AUTH_MODE must be dev or oidc');
  }

  return {
    environment,
    host: optional(env, 'HOST') ?? '0.0.0.0',
    port: integer(env, 'PORT', 8080, 1, 65535),
    databaseUrl: required(env, 'DATABASE_URL'),
    dbPoolMax: integer(env, 'DB_POOL_MAX', 10, 1, 100),
    logLevel: optional(env, 'LOG_LEVEL') ?? 'info',
    auth,
    webDistDir: optional(env, 'WEB_DIST_DIR'),
    sentryDsn: optional(env, 'SENTRY_DSN'),
    release: optional(env, 'RELEASE') ?? 'local',
    trustProxy: hopCount(env, environment),
    demoClock,
    suggest: suggestConfig(env, environment),
  };
}
