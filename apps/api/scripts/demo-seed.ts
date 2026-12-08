/**
 * `npm run demo:seed -w apps/api`: seeds the stage demo on a fresh database through the running server (DEBT-01, A-01).
 * Refuses in production, without DEMO_CLOCK=enabled, or when the database already has a student. "exit-demo" logs only
 * the asymptotics unit and passes every review before Day 21, stopping the day before its Day-21 review; "demo", the
 * main student, enrols on that day with nothing logged. See DEPLOYMENT §8.
 */
import { runDemoCli } from './demo-cli.ts';
import { seedDemo } from './demo-lib.ts';

await runDemoCli('demo:seed', seedDemo);
