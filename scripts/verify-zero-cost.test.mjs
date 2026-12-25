import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, chmodSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, closedMonth, evidenceTemplate, evaluateCostEvidence } from './verify-zero-cost.mjs';

const now = new Date('2026-12-25T10:00:00Z');
const complete = (date = now) => {
  const data = evidenceTemplate(date);
  data.operatorReviewed = true;
  const checkedOn = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  for (const row of data.services) Object.assign(row, {
    status: 'active', grossBilledPaise: 0, maximumNextMonthPaise: 0,
    noAutomaticPaidOverage: true, includesAllocatedSharedAndAnnualCosts: true,
    checkedOn, billingEvidenceRef:'SYNTHETIC-BILL', planEvidenceRef:'SYNTHETIC-PLAN'
  });
  return data;
};
const has = (data, code) => {
  const result = evaluateCostEvidence(data, now);
  assert.equal(result.status, 'blocked');
  assert.ok(result.issues.some(issue => issue.code === code), JSON.stringify(result));
};
test('closed billing month uses India calendar boundaries', () => {
  assert.equal(closedMonth(new Date('2026-12-31T18:29:59Z')), '2026-11');
  assert.equal(closedMonth(new Date('2026-12-31T18:30:00Z')), '2026-12');
});
test('unfilled template cannot certify anything', () => {
  assert.equal(evidenceTemplate(now).services.length, CATEGORIES.length);
  has(evidenceTemplate(now),'OPERATOR_REVIEW_REQUIRED');
});
test('complete synthetic evidence is explicitly not independent certification', () => {
  const result = evaluateCostEvidence(complete(), now);
  assert.equal(result.status,'evidence_complete_not_certified');
  assert.equal(result.independentlyVerified,false);
  assert.equal(result.issues.length,0);
});
test('any nonzero, negative, missing or string bill blocks', () => {
  for (const value of [1,-1,null,'0',undefined]) {
    const data = complete(); data.services[0].grossBilledPaise = value;
    has(data,'GROSS_BILL_NOT_ZERO');
  }
});
test('next month and automatic overage must be bounded to zero', () => {
  const data = complete(); data.services[0].maximumNextMonthPaise = 1;
  data.services[1].noAutomaticPaidOverage = false;
  has(data,'NEXT_MONTH_COST_NOT_BOUNDED_TO_ZERO'); has(data,'PAID_OVERAGE_NOT_DISABLED');
});
test('shared or annual expenses must be included', () => {
  const data = complete(); data.services[0].includesAllocatedSharedAndAnnualCosts = false;
  has(data,'SHARED_OR_ANNUAL_COST_UNVERIFIED');
});
test('required active status and optional disabled status are distinguished', () => {
  const data = complete(); data.services.find(r=>r.category==='cosmos').status='disabled';
  assert.equal(evaluateCostEvidence(data,now).status,'evidence_complete_not_certified');
  data.services[0].status='disabled'; has(data,'REQUIRED_SERVICE_NOT_ACTIVE');
});
test('missing, duplicate and unknown categories block', () => {
  const data = complete(); data.services.pop(); has(data,'MISSING_SERVICE');
  data.services.push({...data.services[0]}); has(data,'DUPLICATE_SERVICE');
  data.services[0].category='invented'; has(data,'UNKNOWN_SERVICE');
});
test('stale, future and malformed review dates block', () => {
  for (const value of ['2026-12-17','2026-12-26','2026-02-30',null]) {
    const data=complete(); data.services[0].checkedOn=value; has(data,'STALE_OR_INVALID_REVIEW_DATE');
  }
});
test('wrong month, operator state, scope and currency block', () => {
  const data=complete(); data.billingMonth='2026-12'; data.operatorReviewed=false;
  data.currency='USD'; has(data,'INVALID_CONTRACT'); has(data,'CLOSED_MONTH_REQUIRED'); has(data,'OPERATOR_REVIEW_REQUIRED');
});
test('absent or malformed evidence references never echo private contents', () => {
  const data=complete(); data.services[0].billingEvidenceRef='private/path?token=SECRET';
  const result=evaluateCostEvidence(data,now);
  has(data,'EVIDENCE_REFERENCE_REQUIRED'); assert.ok(!JSON.stringify(result).includes('SECRET'));
});
const cli = fileURLToPath(new URL('./verify-zero-cost.mjs',import.meta.url));
const run = (args, env = {}) => spawnSync(process.execPath,[cli,...args],{
  encoding:'utf8', env:{...process.env,CI:'',GITHUB_ACTIONS:'',...env}
});
test('CLI generates an unverified template', () => {
  const r=run(['--template']); assert.equal(r.status,0);
  assert.equal(JSON.parse(r.stdout).operatorReviewed,false);
});
test('CLI accepts a private outside-repo file but not in CI', () => {
  const dir=mkdtempSync(join(tmpdir(),'bullioniq-cost-'));
  try {
    const file=join(dir,'evidence.json'); writeFileSync(file,JSON.stringify(complete(new Date())),{mode:0o600});
    let r=run([file]); assert.equal(r.status,0,r.stderr+r.stdout);
    assert.equal(JSON.parse(r.stdout).independentlyVerified,false);
    r=run([file],{CI:'true'}); assert.equal(r.status,1); assert.match(r.stderr,/PRIVATE_OPERATOR_EXECUTION_ONLY/);
    r=run([file],{GITHUB_ACTIONS:'true'}); assert.equal(r.status,1);
    writeFileSync(file,'bad json SECRET');
    r=run([file]); assert.equal(r.status,1); assert.ok(!r.stderr.includes('SECRET')); assert.ok(!r.stderr.includes(file));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('CLI rejects repo files, relative paths, permissive files and symbolic links', () => {
  assert.equal(run([cli]).status,1); assert.equal(run(['relative.json']).status,1);
  if (process.platform==='win32') return;
  const dir=mkdtempSync(join(tmpdir(),'bullioniq-cost-'));
  try {
    const file=join(dir,'evidence.json'); writeFileSync(file,JSON.stringify(complete(new Date())),{mode:0o600});
    const alias=join(dir,'alias.json'); symlinkSync(file,alias); assert.equal(run([alias]).status,1);
    chmodSync(file,0o644); assert.equal(run([file]).status,1);
    chmodSync(file,0o600); writeFileSync(file,'x'.repeat(65537)); assert.equal(run([file]).status,1);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
