import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REQUIRED = Object.freeze([
  'frontend-hosting', 'api-hosting', 'persistent-storage', 'backup-storage',
  'private-worker-scheduler', 'github-actions', 'trisend-auth', 'market-feed',
  'monitoring', 'network-egress'
]);
const OPTIONAL = Object.freeze(['cosmos', 'email-delivery', 'domain-dns', 'android-distribution']);
export const CATEGORIES = Object.freeze([...REQUIRED, ...OPTIONAL]);
const MAX_BYTES = 65536;
const indiaDay = now => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(now);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const opaqueRef = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const validPaise = value => Number.isSafeInteger(value) && value >= 0;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function closedMonth(now = new Date()) {
  const day = indiaDay(now);
  const year = Number(day.slice(0, 4)), month = Number(day.slice(5, 7));
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

export function evidenceTemplate(now = new Date()) {
  return {
    version: 1, scope: 'full-bullioniq-operating-cost', currency: 'INR', billingMonth: closedMonth(now),
    operatorReviewed: false,
    services: CATEGORIES.map(category => ({
      category, status: 'unverified', grossBilledPaise: null, maximumNextMonthPaise: null,
      noAutomaticPaidOverage: false, includesAllocatedSharedAndAnnualCosts: false,
      checkedOn: null, billingEvidenceRef: null, planEvidenceRef: null
    }))
  };
}

// Validates consistency/completeness only. Evidence refs are private operator-reviewed
// records, not authenticated invoices; a green result is NOT independently verified billing.
export function evaluateCostEvidence(input, now = new Date()) {
  const month = closedMonth(now);
  const today = indiaDay(now);
  const issues = [];
  const add = (code, category) => issues.push(category ? { code, category } : { code });
  if (!isRecord(input) || input.version !== 1 || input.scope !== 'full-bullioniq-operating-cost' || input.currency !== 'INR')
    add('INVALID_CONTRACT');
  if (input?.billingMonth !== month) add('CLOSED_MONTH_REQUIRED');
  if (input?.operatorReviewed !== true) add('OPERATOR_REVIEW_REQUIRED');
  const rows = Array.isArray(input?.services) ? input.services : [];
  if (rows.length !== CATEGORIES.length) add('SERVICE_COUNT_MISMATCH');
  const byCategory = new Map();
  for (const row of rows.slice(0, CATEGORIES.length + 1)) {
    if (!isRecord(row) || !CATEGORIES.includes(row.category)) {
      add('UNKNOWN_SERVICE');
      continue;
    }
    if (byCategory.has(row.category)) add('DUPLICATE_SERVICE', row.category);
    else byCategory.set(row.category, row);
  }
  for (const category of CATEGORIES) {
    const row = byCategory.get(category);
    if (!row) { add('MISSING_SERVICE', category); continue; }
    if (!['active', 'disabled'].includes(row.status)) add('SERVICE_UNVERIFIED', category);
    if (REQUIRED.includes(category) && row.status !== 'active') add('REQUIRED_SERVICE_NOT_ACTIVE', category);
    if (!validPaise(row.grossBilledPaise) || row.grossBilledPaise !== 0) add('GROSS_BILL_NOT_ZERO', category);
    if (!validPaise(row.maximumNextMonthPaise) || row.maximumNextMonthPaise !== 0) add('NEXT_MONTH_COST_NOT_BOUNDED_TO_ZERO', category);
    if (row.noAutomaticPaidOverage !== true) add('PAID_OVERAGE_NOT_DISABLED', category);
    if (row.includesAllocatedSharedAndAnnualCosts !== true) add('SHARED_OR_ANNUAL_COST_UNVERIFIED', category);
    if (!validDay(row.checkedOn) || row.checkedOn > today ||
        Date.parse(today) - Date.parse(row.checkedOn) > 7 * 86400000) add('STALE_OR_INVALID_REVIEW_DATE', category);
    if (!opaqueRef(row.billingEvidenceRef) || !opaqueRef(row.planEvidenceRef)) add('EVIDENCE_REFERENCE_REQUIRED', category);
  }
  return {
    status: issues.length === 0 ? 'evidence_complete_not_certified' : 'blocked',
    billingMonth: month,
    requiredServices: CATEGORIES.length,
    reviewedServices: byCategory.size,
    independentlyVerified: false,
    issues
  };
}

const inside = (root, path) => {
  const rel = relative(root, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep));
};

async function loadPrivateEvidence(path) {
  if (!isAbsolute(path)) throw new Error('PRIVATE_ABSOLUTE_PATH_REQUIRED');
  const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
  const actual = await realpath(path);
  // Resolve parent aliases before checking the root; reject final symlinks and nonregular files at open.
  if (inside(root, actual)) throw new Error('OUTSIDE_REPOSITORY_REQUIRED');
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES || (process.platform !== 'win32' && (stat.mode & 0o077)))
      throw new Error('PRIVATE_REGULAR_BOUNDED_FILE_REQUIRED');
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const result = await handle.read(buffer, bytes, buffer.length - bytes, null);
      if (!result.bytesRead) break;
      bytes += result.bytesRead;
    }
    if (bytes > MAX_BYTES) throw new Error('PRIVATE_REGULAR_BOUNDED_FILE_REQUIRED');
    return JSON.parse(buffer.subarray(0, bytes).toString('utf8'));
  } finally { await handle.close(); }
}

export async function main(args = process.argv.slice(2), env = process.env) {
  if (args.length === 1 && args[0] === '--template') {
    console.log(JSON.stringify(evidenceTemplate(), null, 2));
    return 0;
  }
  if (env.GITHUB_ACTIONS === 'true' || env.CI === 'true') {
    console.error(JSON.stringify({ status: 'blocked', code: 'PRIVATE_OPERATOR_EXECUTION_ONLY' }));
    return 1;
  }
  if (args.length !== 1) {
    console.error(JSON.stringify({ status: 'blocked', code: 'EVIDENCE_FILE_REQUIRED' }));
    return 1;
  }
  try {
    const result = evaluateCostEvidence(await loadPrivateEvidence(args[0]));
    console.log(JSON.stringify(result, null, 2));
    return result.status === 'evidence_complete_not_certified' ? 0 : 1;
  } catch {
    // Do not disclose private path, file contents, or JSON parse details.
    console.error(JSON.stringify({ status: 'blocked', code: 'EVIDENCE_FILE_UNREADABLE_OR_UNSAFE' }));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
