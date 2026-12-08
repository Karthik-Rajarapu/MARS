/**
 * `npm run demo:seed -w apps/api`: seeds one stage-demo student on a fresh database through the running server
 * (DEBT-01, A-01). Refuses in production, without DEMO_CLOCK=enabled, or when the database already has a student.
 * Day 0: logs every Computer Networks and Algorithms unit. Day 1: answers the review quiz with questions 1, 3, 5, …
 * correct and 2, 4, 6, … wrong (SEED_PATTERN), and prints the score the server gives.
 */
import { runDemoCli } from './demo-cli.ts';
import { seedDemo } from './demo-lib.ts';

await runDemoCli('demo:seed', seedDemo);
