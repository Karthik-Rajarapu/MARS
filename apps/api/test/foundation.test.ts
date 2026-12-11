/**
 * Application foundation (D-09, D-18): configuration safety, forward-only migrations, health checks,
 * token verification and registration. Runs against real PostgreSQL.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { decodeJwt, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import Fastify from 'fastify';
import { trustProxyOption } from '../src/app.ts';
import { ConfigError, loadConfig } from '../src/config.ts';
import { AuthError, createOidcVerifier, DEV_TOKEN_TTL_SECONDS } from '../src/auth/verifier.ts';
import { migrate, pendingMigrations } from '../src/db/migrate.ts';
import { call, createTestApp, createTestDatabase, type TestApp } from './support/harness.ts';

describe('configuration (D-18)', () => {
  it('refuses dev authentication in production', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' }), ConfigError);
  });

  it('defaults to OIDC in production and requires its settings', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x' }), /OIDC_ISSUER/);
    const config = loadConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://x',
      OIDC_ISSUER: 'https://id.example.com/',
      OIDC_AUDIENCE: 'https://api.example.com',
      OIDC_CLIENT_ID: 'spa',
      TRUST_PROXY: '1',
    });
    assert.equal(config.auth.mode, 'oidc');
    assert.equal(config.trustProxy, 1);
  });

  it('requires TRUST_PROXY in production: no default proxy topology', () => {
    const production = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x', OIDC_ISSUER: 'https://id.example.com/', OIDC_AUDIENCE: 'https://api.example.com', OIDC_CLIENT_ID: 'spa' };
    assert.throws(
      () => loadConfig(production),
      (e: unknown) => e instanceof ConfigError && /TRUST_PROXY is required in production/.test(e.message) && /number of trusted proxy hops/.test(e.message) && /1 on Cloud Run/.test(e.message),
    );
    assert.equal(loadConfig({ ...production, TRUST_PROXY: '0' }).trustProxy, 0, 'an explicit 0 is allowed');
  });

  it('requires DATABASE_URL', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'test', AUTH_MODE: 'dev' }), /DATABASE_URL/);
  });

  it('requires NODE_ENV and never defaults to development (fail closed)', () => {
    assert.throws(() => loadConfig({ AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' }), (e: unknown) => e instanceof ConfigError && /NODE_ENV/.test(e.message));
  });

  it('defaults to OIDC outside production too: dev sign-in needs an explicit AUTH_MODE=dev', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'development', DATABASE_URL: 'postgres://x' }), /OIDC_ISSUER/);
    assert.equal(loadConfig({ NODE_ENV: 'development', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' }).auth.mode, 'dev');
  });

  it('parses TRUST_PROXY as a hop count, defaulting to 0 outside production', () => {
    const base = { NODE_ENV: 'development', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' };
    assert.equal(loadConfig(base).trustProxy, 0);
    assert.equal(loadConfig({ ...base, TRUST_PROXY: '0' }).trustProxy, 0);
    assert.equal(loadConfig({ ...base, TRUST_PROXY: '2' }).trustProxy, 2);
    assert.equal(loadConfig({ ...base, TRUST_PROXY: '10' }).trustProxy, 10);
  });

  it('resolves the client address by hop count: forged X-Forwarded-For entries are ignored (audit §4G)', async () => {
    const ipWith = async (hops: number, forwardedFor: string) => {
      const app = Fastify({ trustProxy: trustProxyOption(hops) });
      app.get('/ip', async (request) => ({ ip: request.ip }));
      const response = await app.inject({ method: 'GET', url: '/ip', remoteAddress: '10.0.0.1', headers: { 'x-forwarded-for': forwardedFor } });
      await app.close();
      return (response.json() as { ip: string }).ip;
    };
    // The client forged "6.6.6.6"; our one proxy (the socket peer 10.0.0.1) appended the real client 203.0.113.7.
    assert.equal(await ipWith(0, '6.6.6.6, 203.0.113.7'), '10.0.0.1', '0 hops: the socket peer, headers ignored');
    assert.equal(await ipWith(1, '6.6.6.6, 203.0.113.7'), '203.0.113.7', '1 hop: the entry our proxy appended');
    assert.equal(await ipWith(2, '6.6.6.6, 203.0.113.7'), '6.6.6.6', '2 hops trusts one entry more');
  });

  it("rejects booleans, negatives and out-of-range TRUST_PROXY values with a hop-count message", () => {
    const base = { NODE_ENV: 'development', AUTH_MODE: 'dev', DATABASE_URL: 'postgres://x' };
    for (const value of ['true', 'false', '-1', '11', '1.5']) {
      assert.throws(() => loadConfig({ ...base, TRUST_PROXY: value }), (e: unknown) => e instanceof ConfigError && /hop count/.test(e.message), value);
    }
  });
});

describe('forward-only migrations (D-09 §2)', () => {
  it('applies every migration once, is idempotent, and detects an edited migration', async () => {
    const database = await createTestDatabase({ migrated: false });
    try {
      const pool = database.handle.pool;
      assert.ok((await pendingMigrations(pool)).length >= 2);
      const applied = await migrate(pool);
      assert.deepEqual(applied, ['001_identity', '002_learning', '003_mastery_last_advanced', '004_learning_session_optional_text']);
      assert.deepEqual(await migrate(pool), [], 'a second run applies nothing');
      assert.deepEqual(await pendingMigrations(pool), []);

      await pool.query(`UPDATE schema_migrations SET checksum = 'tampered' WHERE version = '001_identity'`);
      await assert.rejects(migrate(pool), /modified \(checksum mismatch\)/);
    } finally {
      await database.drop();
    }
  });
});

describe('health checks', () => {
  it('readyz reports unavailable while migrations are pending, and ready once applied', async () => {
    const database = await createTestDatabase({ migrated: false });
    const t = await createTestApp({ database });
    try {
      assert.equal((await call(t.app, 'GET', '/healthz', null)).status, 200);
      const pending = await call(t.app, 'GET', '/readyz', null);
      assert.equal(pending.status, 503);
      assert.equal(pending.body.reason, 'migrations_pending');
      await migrate(database.handle.pool);
      assert.equal((await call(t.app, 'GET', '/readyz', null)).status, 200);
    } finally {
      await t.close();
      await database.drop();
    }
  });
});

describe('HTTP baseline', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => t.close());

  it('echoes a valid request id and sets security headers', async () => {
    const r = await call(t.app, 'GET', '/healthz', null, undefined, { 'x-request-id': 'req-12345678' });
    assert.equal(r.response.headers['x-request-id'], 'req-12345678');
    assert.match(String(r.response.headers['content-security-policy']), /default-src 'self'/);
    assert.equal(r.response.headers['x-content-type-options'], 'nosniff');
  });

  it('rejects requests without a valid token (401)', async () => {
    assert.equal((await call(t.app, 'GET', '/api/me', null)).status, 401);
    assert.equal((await call(t.app, 'GET', '/api/me', 'not-a-jwt')).status, 401);
  });

  it('registers a student once, with a validated timezone (D-18, D-27)', async () => {
    const token = await t.token('dev|alice');
    assert.equal((await call(t.app, 'GET', '/api/me', token)).body.error, 'not_registered');
    assert.equal((await call(t.app, 'POST', '/api/me', token, { timezone: 'Mars/Olympus' })).status, 400);
    assert.equal((await call(t.app, 'POST', '/api/me', token, { timezone: 'Asia/Kolkata', role: 'admin' })).status, 400, 'unknown fields are rejected');
    const first = await call(t.app, 'POST', '/api/me', token, { timezone: 'Asia/Kolkata' });
    assert.equal(first.status, 200);
    const again = await call(t.app, 'POST', '/api/me', token, { timezone: 'Europe/Paris' });
    assert.equal(again.body.userId, first.body.userId);
    assert.equal(again.body.timezone, 'Asia/Kolkata', 'the timezone is fixed at registration');
    const me = await call(t.app, 'GET', '/api/me', token);
    assert.deepEqual(me.body, { userId: first.body.userId, timezone: 'Asia/Kolkata', journey: null });
  });

  it('exposes public configuration without secrets', async () => {
    const r = await call(t.app, 'GET', '/api/config', null);
    assert.deepEqual(r.body, { environment: 'test', authMode: 'dev', oidc: null, demoClock: false });
  });
});

describe('OIDC token verification (D-18)', () => {
  let server: Server;
  let issuer: string;
  let privateKey: CryptoKey;
  let otherKey: CryptoKey;

  before(async () => {
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    otherKey = (await generateKeyPair('RS256')).privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    server = createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/.well-known/openid-configuration') res.end(JSON.stringify({ issuer, jwks_uri: `${issuer}/jwks` }));
      else if (req.url === '/jwks') res.end(JSON.stringify({ keys: [jwk] }));
      else res.writeHead(404).end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    issuer = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`;
  });
  after(() => server.close());

  const sign = (key: CryptoKey, claims: { iss?: string; aud?: string; exp?: string; sub?: string }) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(claims.iss ?? issuer)
      .setAudience(claims.aud ?? 'mars-api')
      .setSubject(claims.sub ?? 'auth0|student-1')
      .setIssuedAt()
      .setExpirationTime(claims.exp ?? '5m')
      .sign(key);

  it('accepts a token signed by the issuer for the configured audience', async () => {
    const verifier = createOidcVerifier({ mode: 'oidc', issuer, audience: 'mars-api', clientId: 'spa', scope: 'openid', jwksUrl: null });
    assert.deepEqual(await verifier.verify(await sign(privateKey, {})), { issuer, subject: 'auth0|student-1' });
  });

  it('rejects wrong audience, wrong issuer, expired tokens and foreign signatures', async () => {
    const verifier = createOidcVerifier({ mode: 'oidc', issuer, audience: 'mars-api', clientId: 'spa', scope: 'openid', jwksUrl: null });
    await assert.rejects(verifier.verify(await sign(privateKey, { aud: 'other-api' })), AuthError);
    await assert.rejects(verifier.verify(await sign(privateKey, { iss: 'https://evil.example.com' })), AuthError);
    await assert.rejects(verifier.verify(await sign(privateKey, { exp: '-10m' })), AuthError);
    await assert.rejects(verifier.verify(await sign(otherKey, {})), AuthError);
  });
});

describe('P1-4: dev sign-in lifetime applies only in dev mode', () => {
  it('P1-4: a dev token from /api/dev/token lasts 12 hours', async () => {
    const t = await createTestApp();
    try {
      const r = await call(t.app, 'POST', '/api/dev/token', null, { subject: 'walkthrough' });
      assert.equal(r.status, 200);
      const claims = decodeJwt(r.body.accessToken);
      assert.equal(DEV_TOKEN_TTL_SECONDS, 43_200);
      assert.equal(claims.exp! - claims.iat!, 43_200);
      assert.equal((await call(t.app, 'GET', '/api/me', r.body.accessToken)).body.error, 'not_registered', 'the token is accepted');
    } finally {
      await t.close();
    }
  });

  it('P1-4: with AUTH_MODE=oidc there is no dev issuer and /api/dev/token does not exist', async () => {
    const oidc = { mode: 'oidc', issuer: 'https://id.example.com/', audience: 'mars-api', clientId: 'spa', scope: 'openid', jwksUrl: null } as const;
    const verifier = createOidcVerifier(oidc);
    assert.equal(verifier.devIssuer, null);
    const t = await createTestApp({
      env: { AUTH_MODE: 'oidc', OIDC_ISSUER: oidc.issuer, OIDC_AUDIENCE: oidc.audience, OIDC_CLIENT_ID: oidc.clientId },
      deps: { verifier },
    });
    try {
      assert.equal(t.config.auth.mode, 'oidc');
      assert.equal((await call(t.app, 'POST', '/api/dev/token', null, { subject: 'walkthrough' })).status, 404);
    } finally {
      await t.close();
    }
  });
});
