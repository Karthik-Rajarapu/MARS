/**
 * Access-token verification (D-18). The API verifies every bearer token itself: signature (JWKS),
 * issuer, audience and expiry. A student is identified by (issuer, subject).
 */
import { createRemoteJWKSet, generateKeyPair, jwtVerify, SignJWT, type JWTVerifyGetKey, type CryptoKey } from 'jose';
import type { AuthConfig } from '../config.ts';

export interface Identity {
  readonly issuer: string;
  readonly subject: string;
}

export class AuthError extends Error {
  override readonly name = 'AuthError';
}

export interface TokenVerifier {
  verify(token: string): Promise<Identity>;
  /** Present only in dev mode: mints a token for a local test identity. */
  readonly devIssuer: DevIssuer | null;
}

const ALGORITHMS = ['RS256', 'ES256', 'PS256'];

async function verifyWith(token: string, keys: JWTVerifyGetKey, issuer: string, audience: string): Promise<Identity> {
  try {
    const { payload } = await jwtVerify(token, keys, { issuer, audience, algorithms: ALGORITHMS, clockTolerance: 5, requiredClaims: ['sub', 'exp'] });
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) throw new AuthError('Token has no subject');
    return { issuer, subject: payload.sub };
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError('Invalid or expired access token');
  }
}

/** OIDC: keys come from the issuer's discovery document (or an explicit JWKS URL). */
export function createOidcVerifier(config: Extract<AuthConfig, { mode: 'oidc' }>, fetchImpl: typeof fetch = fetch): TokenVerifier {
  let keys: Promise<JWTVerifyGetKey> | null = null;
  const loadKeys = async (): Promise<JWTVerifyGetKey> => {
    let jwksUrl = config.jwksUrl;
    if (jwksUrl === null) {
      const discovery = `${config.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`;
      const response = await fetchImpl(discovery);
      if (!response.ok) throw new Error(`OIDC discovery failed with HTTP ${response.status}`);
      const body = (await response.json()) as { jwks_uri?: unknown; issuer?: unknown };
      if (typeof body.jwks_uri !== 'string') throw new Error('OIDC discovery document has no jwks_uri');
      jwksUrl = body.jwks_uri;
    }
    return createRemoteJWKSet(new URL(jwksUrl));
  };
  return {
    devIssuer: null,
    async verify(token) {
      keys ??= loadKeys().catch((error: unknown) => {
        keys = null; // retry discovery on the next request
        throw error;
      });
      return verifyWith(token, await keys, config.issuer, config.audience);
    },
  };
}

export const DEV_ISSUER = 'urn:mars:dev-issuer';
export const DEV_AUDIENCE = 'urn:mars:api';

/**
 * P1-4: dev sign-in tokens last 12 hours, so a stage demo or rehearsal does not expire mid-quiz. Only the dev issuer
 * uses it, and that issuer exists only with AUTH_MODE=dev, which config refuses in production. OIDC token lifetimes
 * are the identity provider's and are unchanged.
 */
export const DEV_TOKEN_TTL_SECONDS = 12 * 60 * 60;

export interface DevIssuer {
  mint(subject: string, ttlSeconds?: number): Promise<string>;
}

/** Development only (refused in production by config): an in-memory key pair, regenerated at each start. */
export async function createDevVerifier(): Promise<TokenVerifier> {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const getKey: JWTVerifyGetKey = async () => publicKey as CryptoKey;
  const devIssuer: DevIssuer = {
    mint: (subject, ttlSeconds = DEV_TOKEN_TTL_SECONDS) =>
      new SignJWT({})
        .setProtectedHeader({ alg: 'ES256' })
        .setIssuer(DEV_ISSUER)
        .setAudience(DEV_AUDIENCE)
        .setSubject(subject)
        .setIssuedAt()
        .setExpirationTime(`${ttlSeconds}s`)
        .sign(privateKey),
  };
  return { devIssuer, verify: (token) => verifyWith(token, getKey, DEV_ISSUER, DEV_AUDIENCE) };
}

export async function createVerifier(config: AuthConfig): Promise<TokenVerifier> {
  return config.mode === 'dev' ? createDevVerifier() : createOidcVerifier(config);
}
