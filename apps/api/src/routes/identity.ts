/** Public configuration, dev sign-in (dev mode only) and student registration (D-18). */
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { DevTokenBody, DevTokenResponse, ErrorBody, Me, PublicConfig, RegisterBody } from '@mars/contracts';
import { authenticate, type AppDeps } from '../app.ts';
import { DEV_TOKEN_TTL_SECONDS, type Identity } from '../auth/verifier.ts';
import type { DatabaseHandle } from '../db/pool.ts';
import { AppError, badRequest } from '../http/errors.ts';
import { findActiveJourney, toJourneySummary } from '../services/journeys.ts';
import { isValidTimeZone } from '../time.ts';

export interface Student {
  readonly id: string;
  readonly timezone: string;
}

export function identityOf(request: FastifyRequest): Identity {
  if (request.identity === null) throw new AppError(401, 'unauthorized', 'Not signed in');
  return request.identity;
}

export async function findStudent(database: DatabaseHandle, identity: Identity): Promise<Student | null> {
  const row = await database.db
    .selectFrom('app_user')
    .select(['id', 'timezone'])
    .where('oidc_issuer', '=', identity.issuer)
    .where('oidc_subject', '=', identity.subject)
    .executeTakeFirst();
  return row ?? null;
}

/** The signed-in, registered student. Every student-scoped query is keyed by this id (server-side authorization). */
export async function requireStudent(database: DatabaseHandle, request: FastifyRequest): Promise<Student> {
  const student = await findStudent(database, identityOf(request));
  if (student === null) throw new AppError(403, 'not_registered', 'Complete registration first');
  return student;
}

export function registerIdentityRoutes(api: FastifyInstance, deps: AppDeps): void {
  const app = api.withTypeProvider<TypeBoxTypeProvider>();
  const auth = authenticate(deps.verifier);
  const { config, database } = deps;

  app.get('/config', { schema: { response: { 200: PublicConfig } } }, async () => ({
    environment: config.environment,
    authMode: config.auth.mode,
    oidc: config.auth.mode === 'oidc' ? { authority: config.auth.issuer, clientId: config.auth.clientId, scope: config.auth.scope, audience: config.auth.audience } : null,
    // Config already refuses DEMO_CLOCK in production; the environment check keeps this false there regardless.
    demoClock: config.demoClock && config.environment !== 'production',
  }));

  const devIssuer = deps.verifier.devIssuer;
  if (devIssuer !== null) {
    // Development sign-in. Only exists in dev mode, which config refuses in production (D-18).
    app.post(
      '/dev/token',
      { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { body: DevTokenBody, response: { 200: DevTokenResponse } } },
      // P1-4: dev sign-in lasts 12 hours (DEV_TOKEN_TTL_SECONDS).
      async (request) => ({ accessToken: await devIssuer.mint(`dev|${request.body.subject}`, DEV_TOKEN_TTL_SECONDS) }),
    );
  }

  app.get('/me', { onRequest: auth, schema: { response: { 200: Me, 404: ErrorBody } } }, async (request, reply) => {
    const student = await findStudent(database, identityOf(request));
    if (student === null) return reply.code(404).send({ error: 'not_registered', message: 'Complete registration first' });
    const journey = await findActiveJourney(database.db, student.id);
    return { userId: student.id, timezone: student.timezone, journey: journey === null ? null : toJourneySummary(journey) };
  });

  // Registration is idempotent: the first call creates the student, later calls return it unchanged.
  // The timezone cannot be changed afterwards in the first release (D-27 §2).
  app.post('/me', { onRequest: auth, schema: { body: RegisterBody, response: { 200: Me } } }, async (request) => {
    const identity = identityOf(request);
    if (!isValidTimeZone(request.body.timezone)) throw badRequest('invalid_timezone', 'timezone must be an IANA time zone');
    await database.db
      .insertInto('app_user')
      .values({ oidc_issuer: identity.issuer, oidc_subject: identity.subject, timezone: request.body.timezone })
      .onConflict((oc) => oc.columns(['oidc_issuer', 'oidc_subject']).doNothing())
      .execute();
    const student = await findStudent(database, identity);
    if (student === null) throw new Error('Registration did not persist');
    const journey = await findActiveJourney(database.db, student.id);
    return { userId: student.id, timezone: student.timezone, journey: journey === null ? null : toJourneySummary(journey) };
  });
}
