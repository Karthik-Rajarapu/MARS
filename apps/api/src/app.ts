/**
 * The MARS HTTP application (D-09). Builds a Fastify instance from explicit dependencies so tests can run
 * it against a real database with an injected clock.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { InvalidInputError } from '@mars/core';
import { AuthError, type Identity, type TokenVerifier } from './auth/verifier.ts';
import type { Config } from './config.ts';
import type { DatabaseHandle } from './db/pool.ts';
import { pendingMigrations } from './db/migrate.ts';
import { AppError } from './http/errors.ts';
import { registerDemoClockRoute } from './routes/demo-clock.ts';
import { registerIdentityRoutes } from './routes/identity.ts';
import { registerJourneyRoutes } from './routes/journey.ts';
import { GeminiSuggester, type FallbackReason } from './services/gemini-suggest.ts';
import { keywordLogSuggester, type LogSuggester } from './services/suggest.ts';
import { createDemoClock, type Clock } from './time.ts';

declare module 'fastify' {
  interface FastifyRequest {
    identity: Identity | null;
  }
}

export interface AppDeps {
  readonly config: Config;
  readonly database: DatabaseHandle;
  readonly verifier: TokenVerifier;
  readonly clock: Clock;
  readonly migrationsDir?: string;
  /** Reports unexpected (5xx) errors, e.g. to Sentry. Never receives request bodies. */
  readonly reportError?: (error: unknown, context: { requestId: string; route: string }) => void;
  /** Test hook: called inside the submission transaction after the core ran, before commit. */
  readonly faultInjection?: { afterCoreBeforeCommit?: () => void };
  /** Q-41 log suggestions. Built from config.suggest when absent; tests inject one. */
  readonly suggester?: LogSuggester;
}

/** The configured suggester (Q-41): keywords only, or Gemini with keyword fallback. Logs only fallback reason codes. */
export function createLogSuggester(config: Config, onFallback?: (reason: FallbackReason, status?: number) => void): LogSuggester {
  if (config.suggest.mode === 'off') return keywordLogSuggester();
  const { apiKey, model, timeoutMs } = config.suggest;
  return new GeminiSuggester({ apiKey, model, timeoutMs }, onFallback === undefined ? {} : { onFallback });
}

const REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

/**
 * Fastify's `trustProxy` for a hop count (config TRUST_PROXY). 0 trusts no proxy. A positive count trusts the
 * `hops` nearest addresses (the socket peer and the X-Forwarded-For entries appended by our own proxies), so the
 * client address is the entry just before them and anything a client prepends is ignored.
 *
 * A function, not the number: Fastify 5.12.8 deliberately treats a numeric trustProxy as "trust nothing", which
 * behind Cloud Run would key every rate limit on the front end's address. Hop trust is sound only because the
 * service is reachable solely through that proxy (DEPLOYMENT §2).
 */
export function trustProxyOption(hops: number): false | ((address: string, hop: number) => boolean) {
  return hops === 0 ? false : (_address, hop) => hop < hops;
}

export async function buildApp(appDeps: AppDeps): Promise<FastifyInstance> {
  const { config } = appDeps;
  // Dev-only demo clock: a forward-only day offset over the injected clock, used by every route (config.demoClock).
  const demoClock = config.demoClock ? createDemoClock(appDeps.clock) : null;
  const suggester =
    appDeps.suggester ??
    createLogSuggester(config, (reason, status) => app.log.warn({ suggestFallback: reason, ...(status === undefined ? {} : { status }) }, 'gemini suggestions unavailable; used keywords'));
  const deps: AppDeps = { ...appDeps, suggester, ...(demoClock === null ? {} : { clock: demoClock.now }) };
  const app = Fastify({
    trustProxy: trustProxyOption(config.trustProxy),
    bodyLimit: 64 * 1024,
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    },
    logger:
      config.environment === 'test'
        ? false
        : {
            level: config.logLevel,
            // Never log credentials. Request bodies (free text, answers) are never logged at all.
            redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'], remove: true },
            serializers: {
              req: (req: FastifyRequest) => ({ method: req.method, url: req.url.split('?')[0] ?? '', remoteAddress: req.ip }),
            },
          },
    // Reject unknown fields instead of silently stripping them; never coerce types.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.decorateRequest('identity', null);
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  const connectSrc = ["'self'"];
  if (config.auth.mode === 'oidc') connectSrc.push(new URL(config.auth.issuer).origin);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc,
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        objectSrc: ["'none'"],
      },
    },
    hsts: config.environment === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
  });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });

  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof AppError) return reply.code(error.status).send({ error: error.code, message: error.message });
    if (error instanceof AuthError) return reply.code(401).send({ error: 'unauthorized', message: error.message });
    const e = error as { validation?: unknown; statusCode?: number; message?: string; code?: string };
    if (e.validation !== undefined) return reply.code(400).send({ error: 'invalid_request', message: e.message ?? 'Invalid request' });
    if (typeof e.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ error: e.code ?? 'bad_request', message: e.message ?? 'Bad request' });
    }
    // A core InvalidInputError on input the server built means an invariant broke: an internal error, not the student's.
    request.log.error({ err: error, coreInvariant: error instanceof InvalidInputError }, 'unhandled error');
    deps.reportError?.(error, { requestId: request.id, route: request.routeOptions.url ?? 'unknown' });
    return reply.code(500).send({ error: 'internal_error', message: `Something went wrong. Reference: ${request.id}` });
  });

  // ── Health (liveness and readiness) ─────────────────────────────────────────────────────────────
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (_request, reply) => {
    try {
      await deps.database.pool.query('SELECT 1');
      const pending = await pendingMigrations(deps.database.pool, deps.migrationsDir);
      if (pending.length > 0) return reply.code(503).send({ status: 'unavailable', reason: 'migrations_pending' });
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable', reason: 'database_unreachable' });
    }
  });

  // ── API ─────────────────────────────────────────────────────────────────────────────────────────
  await app.register(
    async (api) => {
      registerIdentityRoutes(api, deps);
      registerJourneyRoutes(api, deps);
      if (demoClock !== null) registerDemoClockRoute(api, deps, demoClock); // otherwise absent: 404, not 403
    },
    { prefix: '/api' },
  );

  // ── Web app (same origin, D-18) ─────────────────────────────────────────────────────────────────
  const webDir = config.webDistDir === null ? null : resolve(config.webDistDir);
  if (webDir !== null && existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir, index: ['index.html'], wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not_found', message: 'Route not found' });
    });
  } else {
    app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found', message: 'Route not found' }));
  }

  return app;
}

/** onRequest hook for authenticated routes: verifies the bearer token and sets `request.identity`. */
export function authenticate(verifier: TokenVerifier) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const header = request.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw new AuthError('Missing bearer token');
    request.identity = await verifier.verify(header.slice('Bearer '.length).trim());
  };
}
