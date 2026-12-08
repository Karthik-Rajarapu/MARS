/**
 * `npm run demo:run -w apps/api`: rehearses the six stage-demo steps against the running server with new students
 * (DEBT-01, A-01, EXIT-01), printing each step in plain words and stopping at the first unexpected response.
 */
import { runDemoCli } from './demo-cli.ts';
import { rehearseDemo } from './demo-lib.ts';

await runDemoCli('demo:run', rehearseDemo);
