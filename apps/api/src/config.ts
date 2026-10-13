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
  readonly trustProxy: boolean;
}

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

export function loadConfig(env: Env): Config {
  const environment = (optional(env, 'NODE_ENV') ?? 'development') as Environment;
  if (!['development', 'test', 'production'].includes(environment)) throw new ConfigError(`NODE_ENV must be development, test or production`);

  const mode = optional(env, 'AUTH_MODE') ?? (environment === 'production' ? 'oidc' : 'dev');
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
    trustProxy: (optional(env, 'TRUST_PROXY') ?? (environment === 'production' ? 'true' : 'false')) === 'true',
  };
}
