/** Student workflow routes. Every route is authenticated and scoped to the signed-in student (D-18). */
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import type { FastifyInstance } from 'fastify';
import { Type } from 'typebox';
import {
  BuildQuizBody,
  Dashboard,
  ErrorBody,
  ExamList,
  JourneyProgress,
  JourneySummary,
  LogLearningBody,
  LogLearningResponse,
  LogSuggestBody,
  LogSuggestResponse,
  QuizResult,
  QuizView,
  StartJourneyBody,
  SubmitQuizBody,
  SyllabusView,
} from '@mars/contracts';
import { authenticate, type AppDeps } from '../app.ts';
import { badRequest } from '../http/errors.ts';
import { buildQuiz, dashboard, getQuiz, getResult, listExams, logLearning, startJourney, suggestLog, submitQuiz, syllabusView, withJourney } from '../services/commands.ts';
import { progress } from '../services/progress.ts';
import { requireStudent } from './identity.ts';

const QuizParams = Type.Object({ quizId: Type.String({ minLength: 1, maxLength: 64 }) });
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,128}$/;

export function registerJourneyRoutes(api: FastifyInstance, deps: AppDeps): void {
  const app = api.withTypeProvider<TypeBoxTypeProvider>();
  const onRequest = authenticate(deps.verifier);
  const errors = { 400: ErrorBody, 401: ErrorBody, 403: ErrorBody, 404: ErrorBody, 409: ErrorBody, 422: ErrorBody, 423: ErrorBody };
  const student = (request: Parameters<typeof requireStudent>[1]) => requireStudent(deps.database, request);

  app.get('/exams', { onRequest, schema: { response: { 200: ExamList, ...errors } } }, async () => listExams(deps.database.db));

  app.post('/journeys', { onRequest, schema: { body: StartJourneyBody, response: { 200: JourneySummary, ...errors } } }, async (request) =>
    startJourney(deps, await student(request), request.body),
  );

  app.get('/journey/syllabus', { onRequest, schema: { response: { 200: SyllabusView, ...errors } } }, async (request) => syllabusView(deps, await student(request)));

  app.get('/journey/dashboard', { onRequest, schema: { response: { 200: Dashboard, ...errors } } }, async (request) =>
    withJourney(deps, await student(request), dashboard),
  );

  // Read-only: no journey lock, no day-ledger writes (RDY-03, DASH-01).
  app.get('/journey/progress', { onRequest, schema: { response: { 200: JourneyProgress, ...errors } } }, async (request) =>
    progress(deps, await student(request)),
  );

  app.post(
    '/journey/learning-sessions',
    { onRequest, config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { body: LogLearningBody, response: { 200: LogLearningResponse, ...errors } } },
    async (request) => {
      const key = request.headers['idempotency-key'];
      if (typeof key !== 'string' || !IDEMPOTENCY_KEY.test(key)) throw badRequest('idempotency_key_required', 'Send an Idempotency-Key header (8-128 characters)');
      return withJourney(deps, await student(request), (ctx) => logLearning(ctx, request.body, key));
    },
  );

  app.post(
    '/journey/log/suggest',
    { onRequest, config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, schema: { body: LogSuggestBody, response: { 200: LogSuggestResponse, ...errors } } },
    async (request) => suggestLog(deps, await student(request), request.body.text),
  );

  app.post(
    '/journey/quizzes',
    { onRequest, config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { body: BuildQuizBody, response: { 200: QuizView, ...errors } } },
    async (request) => withJourney(deps, await student(request), (ctx) => buildQuiz(ctx, request.body.kind)),
  );

  app.get('/journey/quizzes/:quizId', { onRequest, schema: { params: QuizParams, response: { 200: QuizView, ...errors } } }, async (request) =>
    withJourney(deps, await student(request), (ctx) => getQuiz(ctx, request.params.quizId)),
  );

  app.post(
    '/journey/quizzes/:quizId/submission',
    { onRequest, config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { params: QuizParams, body: SubmitQuizBody, response: { 200: QuizResult, ...errors } } },
    async (request) =>
      withJourney(deps, await student(request), (ctx) => submitQuiz(ctx, request.params.quizId, request.body, deps.faultInjection?.afterCoreBeforeCommit)),
  );

  app.get('/journey/quizzes/:quizId/result', { onRequest, schema: { params: QuizParams, response: { 200: QuizResult, ...errors } } }, async (request) =>
    withJourney(deps, await student(request), (ctx) => getResult(ctx, request.params.quizId)),
  );
}
