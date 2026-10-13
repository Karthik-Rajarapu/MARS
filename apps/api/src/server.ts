/** Process entry point: config → database → verifier → app → listen, with graceful shutdown. */
import { buildApp } from './app.ts';
import { createVerifier } from './auth/verifier.ts';
import { loadConfig } from './config.ts';
import { createDatabase } from './db/pool.ts';
import { systemClock } from './time.ts';

const config = loadConfig(process.env);
const database = createDatabase(config.databaseUrl, config.dbPoolMax, (error) => console.error(JSON.stringify({ level: 'warn', msg: 'idle database connection lost', error: error.message })));

let reportError: ((error: unknown, context: { requestId: string; route: string }) => void) | undefined;
if (config.sentryDsn !== null) {
  // Error reporting is enabled only when a DSN is configured. No PII and no request bodies are sent.
  const Sentry = await import('@sentry/node');
  Sentry.init({ dsn: config.sentryDsn, environment: config.environment, release: config.release, sendDefaultPii: false, tracesSampleRate: 0 });
  reportError = (error, context) => Sentry.captureException(error, { tags: { requestId: context.requestId, route: context.route } });
}

const app = await buildApp({ config, database, verifier: await createVerifier(config.auth), clock: systemClock, ...(reportError ? { reportError } : {}) });

const shutdown = async (signal: string): Promise<void> => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await database.close();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ host: config.host, port: config.port });
app.log.info({ environment: config.environment, release: config.release, authMode: config.auth.mode }, 'MARS API listening');
