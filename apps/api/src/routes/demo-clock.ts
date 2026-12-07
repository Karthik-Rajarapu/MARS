/**
 * Dev-only demo clock for stage demos. Registered only when config.demoClock holds (NODE_ENV not production,
 * AUTH_MODE=dev, DEMO_CLOCK=enabled); otherwise the route does not exist (404). It changes no stored fact:
 * it moves the in-memory offset of the one injected clock, and only later commands read the new time, which
 * opens and closes local days through the day ledger as usual (A-01, DEBT-01).
 */
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { FastifyInstance } from 'fastify';
import { DemoClockAdvanceBody, DemoClockAdvanceResponse, ErrorBody } from '@mars/contracts';
import { authenticate, type AppDeps } from '../app.ts';
import { localDateOf, type DemoClock } from '../time.ts';
import { requireStudent } from './identity.ts';

export function registerDemoClockRoute(api: FastifyInstance, deps: AppDeps, clock: DemoClock): void {
  const app = api.withTypeProvider<TypeBoxTypeProvider>();
  app.post(
    '/dev/clock/advance',
    {
      onRequest: authenticate(deps.verifier), // a valid dev-signed token, like every other route
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { body: DemoClockAdvanceBody, response: { 200: DemoClockAdvanceResponse, 400: ErrorBody, 401: ErrorBody, 403: ErrorBody } },
    },
    async (request) => {
      const student = await requireStudent(deps.database, request);
      const now = clock.advanceDays(request.body.days);
      return { now: now.toISOString(), today: localDateOf(now, student.timezone) };
    },
  );
}
