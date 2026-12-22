import { readFile, appendFile } from 'node:fs/promises';
import { configuredCollectionPlan, shouldSkipCollection } from '../apps/worker/src/collection-schedule.js';

const plan = configuredCollectionPlan();
let report;
try {
  report = JSON.parse(await readFile(new URL('../apps/web/public/data/report.json', import.meta.url), 'utf8'));
} catch (error) {
  // Missing/malformed snapshots do not establish successful collection.
  if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
}
const skip = shouldSkipCollection(plan, report);
console.log(JSON.stringify({ ...plan, skip, reason: skip ? 'Current India day already collected' : 'Collection required' }));
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, 'skip=' + skip + '\n');
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
  '## Collection timing\n\n- Mode: ' + plan.mode + '\n- India date: ' + plan.today +
  '\n- Target (UTC): ' + plan.targetAt + '\n- Preflight (UTC): ' + plan.startedAt +
  '\n- Skip duplicate: ' + skip + '\n');
