import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { scanJavaScript, scanCredentials, scanAndroid, scanWorkflow, scanRepository } from './static-security.mjs';

const js = source => scanJavaScript(source, 'apps/web/src/example.jsx');
const rules = findings => findings.map(f => f.rule);
const has = (findings, rule) => assert.ok(rules(findings).includes(rule), JSON.stringify(findings));

test('safe JSX, functions, callback timers and regex operations have no findings', () => {
  assert.deepEqual(js("const x = <p>{value}</p>; setTimeout(() => 1, 2); /abc/.exec('abc');"), []);
});
test('dynamic evaluation and global/computed Function access are blocked', () => {
  for (const source of ["eval(input);", "window['eval'](input);", "new Function(input);", "globalThis.Function(input);"]) has(js(source), 'JS_DYNAMIC_CODE');
});
test('string timers block but callbacks pass', () => {
  has(js("setTimeout('work()', 1)"), 'JS_STRING_TIMER');
  has(js("window.setInterval('code', 1)"), 'JS_STRING_TIMER');
  assert.deepEqual(js('setTimeout(work, 1)'), []);
});
test('DOM raw HTML and React raw HTML sinks block', () => {
  for (const source of [
    'el.innerHTML = input;', "el['outerHTML'] = input;", 'el.srcdoc = input;',
    "el.insertAdjacentHTML('beforeend', input);", 'document.write(input);',
    'const x = <div dangerouslySetInnerHTML={{__html:input}}/>;',
    'const x = <iframe srcDoc={input}/>;',
    'const props = {dangerouslySetInnerHTML: value};'
  ]) has(js(source), 'JS_HTML_SINK');
});
test('TLS bypass assignment and literal option block', () => {
  for (const source of [
    "process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';",
    'const opts = {rejectUnauthorized:false};',
    "const env = {NODE_TLS_REJECT_UNAUTHORIZED:'0'};"
  ]) has(js(source), 'JS_TLS_OVERRIDE');
  assert.deepEqual(js('const opts = {rejectUnauthorized:true};'), []);
});
test('shell execution imports, namespace, require and explicit shell option block', () => {
  for (const source of [
    "import {exec as run} from 'node:child_process';",
    "import cp from 'node:child_process'; cp.execSync(x);",
    "const {execSync: run} = require('child_process');",
    "require('node:child_process').exec(x);",
    'spawn(command, args, {shell:true});'
  ]) has(js(source), 'JS_SHELL_EXEC');
  assert.deepEqual(js("import {execFileSync} from 'node:child_process'; execFileSync('git', ['status']);"), []);
});
test('parse failures contain no private snippets', () => {
  const result = js('const privateSecret = )');
  has(result, 'JS_PARSE_FAILED');
  assert.ok(!JSON.stringify(result).includes('privateSecret'));
});
test('credential formats are detected without printing matches', () => {
  const samples = [
    ['SECRET_GITHUB_TOKEN', 'gh' + 'p_' + 'A'.repeat(36)],
    ['SECRET_AWS_KEY_ID', 'AK' + 'IA' + 'B'.repeat(16)],
    ['SECRET_GOOGLE_API_KEY', 'AI' + 'za' + 'C'.repeat(35)],
    ['SECRET_PRIVATE_KEY', '-----BEGIN ' + 'RSA PRIVATE KEY-----']
  ];
  for (const [rule, sample] of samples) {
    const result = scanCredentials(sample, 'example.txt'); has(result, rule);
    assert.ok(!JSON.stringify(result).includes(sample));
  }
  assert.deepEqual(scanCredentials('token=PLACEHOLDER', 'example.txt'), []);
});
const manifestPath = 'apps/android/app/src/main/AndroidManifest.xml';
const safeManifest = '<manifest><application android:allowBackup="false" android:usesCleartextTraffic="false"/></manifest>';
test('Android backup and cleartext require affirmative disabled attributes', () => {
  assert.deepEqual(scanAndroid(safeManifest, manifestPath), []);
  const unsafe = '<manifest><!-- <application android:allowBackup="false" android:usesCleartextTraffic="false"/> --><application/></manifest>';
  has(scanAndroid(unsafe, manifestPath), 'ANDROID_BACKUP_NOT_DISABLED');
  has(scanAndroid(unsafe, manifestPath), 'ANDROID_CLEARTEXT_NOT_DISABLED');
  has(scanAndroid(safeManifest.replace('/>', ' android:debuggable="true"/>'), manifestPath), 'ANDROID_MANIFEST_DEBUGGABLE');
});
test('Android WebView and TLS override surfaces block', () => {
  const path = 'apps/android/app/src/main/Main.java';
  has(scanAndroid('view.addJavascriptInterface(x, "name");', path), 'ANDROID_WEBVIEW_SURFACE');
  has(scanAndroid('connection.setHostnameVerifier(v);', path), 'ANDROID_TLS_OVERRIDE');
});
test('in-app workspace requires secure settings, origin-scoped bridge and fixed navigation', () => {
  const path='apps/android/app/src/main/java/in/rajeevstech/bullioniq/MainActivity.java';
  const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assert.deepEqual(scanAndroid(source,path),[]);
  has(scanAndroid(source.replace('setAllowFileAccess(false)','setAllowFileAccess(true)'),path),'ANDROID_UNSAFE_WEBVIEW_SETTING');
  has(scanAndroid(source.replace('Collections.singleton(NavigationPolicy.origin(SITE))','Collections.singleton("*")'),path),'ANDROID_WORKSPACE_POLICY_MISSING');
  has(scanAndroid(source.replace('web.loadUrl(SITE)','web.loadUrl(input)'),path),'ANDROID_UNTRUSTED_LOAD_URL');
  has(scanAndroid(source+'\nweb.addJavascriptInterface(object,"unsafe");',path),'ANDROID_WEBVIEW_SURFACE');
  has(scanAndroid(source+'\nhandler.onReceivedSslError();',path),'ANDROID_WEBVIEW_SURFACE');
});
const workflow = 'name: Safe\non: [pull_request]\npermissions:\n  contents: read\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n';
const workflowPath = '.github/workflows/ci.yml';
const expr = '$' + '{{ github.event.pull_request.title }}';
test('privileged PR triggers, broad write and missing explicit read permission block', () => {
  has(scanWorkflow(workflow.replace('pull_request','pull_request_target'), workflowPath), 'CI_PRIVILEGED_PR_TRIGGER');
  has(scanWorkflow(workflow.replace('permissions:\n  contents: read','permissions: write-all'), workflowPath), 'CI_WRITE_ALL');
  has(scanWorkflow(workflow.replace('permissions:\n  contents: read\n',''), workflowPath), 'CI_EXPLICIT_READ_PERMISSION_REQUIRED');
});
test('untrusted direct shell interpolation blocks inline and multiline runs, env indirection passes', () => {
  has(scanWorkflow(workflow + '      - run: echo "' + expr + '"\n', workflowPath), 'CI_UNTRUSTED_SHELL_INTERPOLATION');
  has(scanWorkflow(workflow + '      - run: |\n          echo "' + expr + '"\n', workflowPath), 'CI_UNTRUSTED_SHELL_INTERPOLATION');
  assert.deepEqual(scanWorkflow(workflow + '      - env:\n          TITLE: ' + expr + '\n        run: echo "$TITLE"\n', workflowPath), []);
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'bullioniq-static-'));
  const files = {
    'apps/web/src/main.jsx': 'const x = <p>safe</p>;',
    'apps/android/app/src/main/Main.java': 'class Main {}',
    [manifestPath]: safeManifest,
    [workflowPath]: workflow + '      - run: echo safe\n'
  };
  const write = (path, source) => { const target = join(root,path); mkdirSync(dirname(target),{recursive:true}); writeFileSync(target,source); };
  for (const [path,source] of Object.entries(files)) write(path,source);
  return {root, paths:Object.keys(files), write, dispose:()=>rmSync(root,{recursive:true,force:true})};
}
test('complete source inventory passes and missing scan scope blocks', () => {
  const f = fixture();
  try {
    const report = scanRepository(f.root,f.paths);
    assert.equal(report.status,'passed_targeted_static_checks');
    assert.equal(report.findingCount,0);
    assert.equal(report.counts.javascript,1);
    const partial = scanRepository(f.root, [f.paths[0]]);
    assert.equal(partial.status,'blocked'); has(partial.findings,'MISSING_SCAN_SCOPE');
  } finally { f.dispose(); }
});
test('repository failure closes on missing, traversing, oversized or symlink source', () => {
  const f=fixture();
  try {
    const missing='scripts/missing.mjs'; const oversized='scripts/big.mjs';
    f.write(oversized,'x'.repeat(1048577));
    const paths=[...f.paths,missing,oversized,'../escape.js'];
    if (process.platform!=='win32') {
      const alias='scripts/alias.mjs'; symlinkSync(join(f.root,f.paths[0]),join(f.root,alias)); paths.push(alias);
    }
    const r=scanRepository(f.root,paths); assert.equal(r.status,'blocked');
    has(r.findings,'SOURCE_UNREADABLE_OR_UNSAFE'); has(r.findings,'UNSAFE_TRACKED_PATH');
  } finally { f.dispose(); }
});
test('test fixture code is not checked as production JS but its credential contents are scanned', () => {
  const f=fixture();
  try {
    const path='apps/web/src/example.test.js';
    f.write(path,"eval('synthetic'); const sample='" + 'gh' + 'p_' + 'A'.repeat(36) + "';");
    const r=scanRepository(f.root,[...f.paths,path]);
    has(r.findings,'SECRET_GITHUB_TOKEN'); assert.ok(!rules(r.findings).includes('JS_DYNAMIC_CODE'));
  } finally { f.dispose(); }
});
