import { parse } from '@babel/parser';
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MAX_SOURCE_BYTES = 1024 * 1024;
const JS = /\.(?:[cm]?js|jsx)$/i;
const TEST = /(?:^|\/)(?:tests?|androidTest)(?:\/|$)|(?:\.test|\.spec)\.[^.]+$/i;
const JS_SCOPE = /^(?:apps\/(?:web\/(?:src|scripts|public)|(?:worker|sync-server)\/src)\/|scripts\/)/;
const JAVA_SCOPE = /^apps\/android\/app\/src\/main\/.*\.java$/;
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const MANIFEST = /^apps\/android\/app\/src\/main\/AndroidManifest\.xml$/;
const SECRET_TEXT = /\.(?:[cm]?js|jsx|cs|java|sh|ps1|json|xml|ya?ml|md|gradle|properties|csproj|config|toml|ini|pem|key|pfx|p12)$/i;
const excluded = path => path === 'package-lock.json' || /^apps\/web\/public\/data\//.test(path);
const findingsFor = (path, sink) => (rule, line = 1) => sink.push({ path, line, rule });
const nodeLine = n => n?.loc?.start?.line ?? 1;
const memberName = n => n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression'
  ? n.computed ? n.property?.type === 'StringLiteral' ? n.property.value : undefined : n.property?.name : undefined;
const keyName = n => n?.key?.type === 'StringLiteral' ? n.key.value : !n?.computed ? n?.key?.name : undefined;
const isName = (n, name) => n?.type === 'Identifier' && n.name === name;
const stringLike = n => n?.type === 'StringLiteral' || n?.type === 'TemplateLiteral';
const globalName = n => n?.type === 'Identifier' ? n.name :
  ['globalThis', 'window', 'global', 'self'].some(name => isName(n?.object, name)) ? memberName(n) : undefined;

function* walk(root) {
  const stack = [root];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== 'object') continue;
    if (typeof value.type === 'string') yield value;
    for (const [key, child] of Object.entries(value)) {
      if (['loc', 'start', 'end', 'extra', 'comments', 'tokens', 'leadingComments', 'trailingComments', 'innerComments'].includes(key)) continue;
      if (Array.isArray(child)) for (const element of child) stack.push(element);
      else if (child && typeof child === 'object') stack.push(child);
    }
  }
}

export function scanJavaScript(source, path) {
  const findings = [];
  const add = findingsFor(path, findings);
  let ast;
  try { ast = parse(source, { sourceType: 'unambiguous', plugins: ['jsx'], errorRecovery: false }); }
  catch (error) { add('JS_PARSE_FAILED', error.loc?.line ?? 1); return findings; }
  const childProcess = new Set();
  const isChildModule = n => ['child_process', 'node:child_process'].includes(n?.value);
  const isRequireChild = n => n?.type === 'CallExpression' && isName(n.callee, 'require') && isChildModule(n.arguments[0]);
  const shellExec = name => ['exec', 'execSync'].includes(name);
  // Resolve straightforward child_process imports and bindings; no interprocedural taint claim.
  for (const n of walk(ast)) {
    if (n.type === 'ImportDeclaration' && isChildModule(n.source)) {
      for (const s of n.specifiers) {
        if (s.type === 'ImportNamespaceSpecifier' || s.type === 'ImportDefaultSpecifier') childProcess.add(s.local.name);
        if (s.type === 'ImportSpecifier' && shellExec(s.imported.name ?? s.imported.value)) add('JS_SHELL_EXEC', nodeLine(s));
      }
    }
    if (n.type === 'VariableDeclarator' && isRequireChild(n.init)) {
      if (n.id.type === 'Identifier') childProcess.add(n.id.name);
      if (n.id.type === 'ObjectPattern') for (const p of n.id.properties) if (shellExec(keyName(p))) add('JS_SHELL_EXEC', nodeLine(p));
    }
  }
  for (const n of walk(ast)) {
    const line = nodeLine(n);
    if (['CallExpression', 'OptionalCallExpression', 'NewExpression'].includes(n.type)) {
      const callee = n.callee;
      const name = globalName(callee);
      const property = memberName(callee);
      if (['eval', 'Function'].includes(name)) add('JS_DYNAMIC_CODE', line);
      if (['setTimeout', 'setInterval'].includes(name) && stringLike(n.arguments[0])) add('JS_STRING_TIMER', line);
      if (property === 'insertAdjacentHTML' || (['write', 'writeln'].includes(property) && isName(callee.object, 'document'))) add('JS_HTML_SINK', line);
      if (shellExec(property) && (childProcess.has(callee.object?.name) || isRequireChild(callee.object))) add('JS_SHELL_EXEC', line);
    }
    if (n.type === 'AssignmentExpression') {
      if (['innerHTML', 'outerHTML', 'srcdoc'].includes(memberName(n.left))) add('JS_HTML_SINK', line);
      if (memberName(n.left) === 'NODE_TLS_REJECT_UNAUTHORIZED') add('JS_TLS_OVERRIDE', line);
    }
    if (n.type === 'JSXAttribute' && ['dangerouslySetInnerHTML', 'srcDoc'].includes(n.name?.name)) add('JS_HTML_SINK', line);
    if (n.type === 'ObjectProperty') {
      if (['dangerouslySetInnerHTML', 'srcDoc'].includes(keyName(n))) add('JS_HTML_SINK', line);
      if (keyName(n) === 'rejectUnauthorized' && n.value?.type === 'BooleanLiteral' && n.value.value === false) add('JS_TLS_OVERRIDE', line);
      if (keyName(n) === 'shell' && n.value?.type === 'BooleanLiteral' && n.value.value === true) add('JS_SHELL_EXEC', line);
      if (keyName(n) === 'NODE_TLS_REJECT_UNAUTHORIZED') add('JS_TLS_OVERRIDE', line);
    }
  }
  return findings;
}

function scanPatterns(source, path, patterns) {
  const findings = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const [rule, pattern] of patterns) if (pattern.test(lines[i])) findings.push({ path, line: i + 1, rule });
  }
  return findings;
}

export function scanCredentials(source, path) {
  // Deliberately narrow high-confidence credential formats; never emit matched values.
  return scanPatterns(source, path, [
    ['SECRET_PRIVATE_KEY', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
    ['SECRET_GITHUB_TOKEN', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
    ['SECRET_AWS_KEY_ID', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
    ['SECRET_GOOGLE_API_KEY', /\bAIza[0-9A-Za-z_-]{35}\b/]
  ]);
}

export function scanAndroid(source, path) {
  if (MANIFEST.test(path)) {
    const findings = [];
    // Remove XML comments so a comment cannot satisfy the affirmative application policy.
    const cleaned = source.replace(/<!--[\s\S]*?-->/g, '');
    const app = cleaned.match(/<application\b[^>]*>/);
    if (!app || !/\bandroid:allowBackup\s*=\s*["']false["']/.test(app[0])) findings.push({ path, line: 1, rule: 'ANDROID_BACKUP_NOT_DISABLED' });
    if (!app || !/\bandroid:usesCleartextTraffic\s*=\s*["']false["']/.test(app[0])) findings.push({ path, line: 1, rule: 'ANDROID_CLEARTEXT_NOT_DISABLED' });
    if (app && /\bandroid:debuggable\s*=\s*["']true["']/.test(app[0])) findings.push({ path, line: 1, rule: 'ANDROID_MANIFEST_DEBUGGABLE' });
    return findings;
  }
  // An app-owned WebView is permitted only in the reviewed Android entry point.
  // All previously-prohibited unsafe bridge/TLS surfaces remain prohibited.
  const workspace = path === 'apps/android/app/src/main/java/in/rajeevstech/bullioniq/MainActivity.java';
  const findings = scanPatterns(source, path, [
    ['ANDROID_WEBVIEW_SURFACE', /\b(?:addJavascriptInterface|onReceivedSslError|evaluateJavascript|loadDataWithBaseURL)\b/],
    ['ANDROID_TLS_OVERRIDE', /\b(?:setHostnameVerifier|setDefaultHostnameVerifier|setDefaultSSLSocketFactory|setSSLSocketFactory)\s*\(/],
    ['ANDROID_UNSAFE_WEBVIEW_SETTING', /\b(?:setAllowFileAccess|setAllowContentAccess|setAllowFileAccessFromFileURLs|setAllowUniversalAccessFromFileURLs|setWebContentsDebuggingEnabled|setJavaScriptCanOpenWindowsAutomatically|setSupportMultipleWindows)\s*\(\s*(?!false\s*\))[^)]*\)/],
    ['ANDROID_UNSAFE_MIXED_CONTENT', /\bsetMixedContentMode\s*\(\s*(?!WebSettings\.MIXED_CONTENT_NEVER_ALLOW\s*\))[^)]*\)/],
    ['ANDROID_UNTRUSTED_LOAD_URL', /\bloadUrl\s*\(\s*(?!SITE\s*\))[^)]*\)/]
  ]);
  if (!workspace) findings.push(...scanPatterns(source, path, [['ANDROID_WEBVIEW_SURFACE', /\b(?:WebView|WebViewCompat|setJavaScriptEnabled|setAllowFileAccess|setAllowUniversalAccessFromFileURLs)\b/]]));
  else {
    const required = [
      'settings.setAllowFileAccess(false)', 'settings.setAllowContentAccess(false)',
      'settings.setAllowFileAccessFromFileURLs(false)', 'settings.setAllowUniversalAccessFromFileURLs(false)',
      'settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW)',
      'settings.setJavaScriptCanOpenWindowsAutomatically(false)', 'settings.setSupportMultipleWindows(false)',
      'WebView.setWebContentsDebuggingEnabled(false)', 'setAcceptThirdPartyCookies(web, false)',
      'NavigationPolicy.allows(SITE, request.getUrl().toString())',
      'Collections.singleton(NavigationPolicy.origin(SITE))',
      '!isMainFrame || !NavigationPolicy.allows(SITE, sourceOrigin.toString())'
    ];
    for (const check of required) if (!source.includes(check)) findings.push({path,line:1,rule:'ANDROID_WORKSPACE_POLICY_MISSING'});
    const bridges = source.match(/\baddWebMessageListener\s*\(/g) || [];
    if (bridges.length !== 1 || !source.includes('addWebMessageListener(web, "BullionIQFiles",'))
      findings.push({path,line:1,rule:'ANDROID_UNRESTRICTED_MESSAGE_BRIDGE'});
  }
  return findings;
}

export function scanWorkflow(source, path) {
  const findings = scanPatterns(source, path, [
    ['CI_PRIVILEGED_PR_TRIGGER', /\bpull_request_target\b/],
    ['CI_WRITE_ALL', /^\s*permissions\s*:\s*write-all\b/]
  ]);
  if (!/^permissions:\s*(?:read-all\s*$|\r?\n\s+contents:\s*read\s*$)/m.test(source)) {
    findings.push({ path, line: 1, rule: 'CI_EXPLICIT_READ_PERMISSION_REQUIRED' });
  }
  // Detect direct untrusted event interpolation in shell run blocks; env indirection is allowed.
  const lines = source.split(/\r?\n/);
  let blockIndent = null;
  const unsafe = /\$\{\{\s*(?:github\.event\.(?:pull_request|issue|comment|review|head_commit|commits)\b|github\.head_ref\b|inputs\b|github\.event\.inputs\b)/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const indent = line.match(/^\s*/)[0].length;
    const run = line.match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
    if (line.trim() && blockIndent !== null && indent <= blockIndent) blockIndent = null;
    if (run) {
      if (unsafe.test(run[2])) findings.push({ path, line: i + 1, rule: 'CI_UNTRUSTED_SHELL_INTERPOLATION' });
      const keyIndent = run[1].length + (line.trimStart().startsWith('- ') ? 2 : 0);
      if (/^[|>][-+]?\d?\s*(?:#.*)?$/.test(run[2]) || !run[2]) blockIndent = keyIndent;
    } else if (blockIndent !== null && unsafe.test(line)) findings.push({ path, line: i + 1, rule: 'CI_UNTRUSTED_SHELL_INTERPOLATION' });
  }
  return findings;
}

const validPath = path => typeof path === 'string' && path.length > 0 && !isAbsolute(path) &&
  !/[\x00-\x1f\\]/.test(path) && path.split('/').every(p => p.length && p !== '.' && p !== '..');
function inRoot(root, candidate) {
  const rel = relative(root, candidate);
  return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep);
}

export function scanRepository(root, trackedPaths) {
  const canonicalRoot = realpathSync(root);
  const findings = [];
  const counts = { javascript: 0, androidJava: 0, androidManifest: 0, workflows: 0, credentialFiles: 0 };
  for (const path of [...new Set(trackedPaths)].sort()) {
    if (!validPath(path)) { findings.push({ path: '<invalid-path>', line: 1, rule: 'UNSAFE_TRACKED_PATH' }); continue; }
    if (excluded(path)) continue;
    const js = JS_SCOPE.test(path) && JS.test(path) && !TEST.test(path);
    const java = JAVA_SCOPE.test(path), manifest = MANIFEST.test(path), workflow = WORKFLOW.test(path);
    const credentials = SECRET_TEXT.test(path) || /(?:^|\/)\.env(?:\.|$)/.test(path);
    if (!js && !java && !manifest && !workflow && !credentials) continue;
    let source;
    try {
      const target = resolve(canonicalRoot, path);
      const stat = lstatSync(target);
      if (!stat.isFile() || stat.size > MAX_SOURCE_BYTES || !inRoot(canonicalRoot, realpathSync(target))) throw new Error('unsafe source');
      source = readFileSync(target, 'utf8');
      if (source.includes('\0') || source.includes('\uFFFD')) throw new Error('invalid source encoding');
    } catch { findings.push({ path, line: 1, rule: 'SOURCE_UNREADABLE_OR_UNSAFE' }); continue; }
    if (js) { counts.javascript++; findings.push(...scanJavaScript(source, path)); }
    if (java) { counts.androidJava++; findings.push(...scanAndroid(source, path)); }
    if (manifest) { counts.androidManifest++; findings.push(...scanAndroid(source, path)); }
    if (workflow) { counts.workflows++; findings.push(...scanWorkflow(source, path)); }
    if (credentials) { counts.credentialFiles++; findings.push(...scanCredentials(source, path)); }
  }
  // A partial checkout or accidentally changed scan scope must not produce a clean report.
  for (const [scope, count] of Object.entries(counts)) if (count === 0) findings.push({ path: '<scope>', line: 1, rule: 'MISSING_SCAN_SCOPE', scope });
  // Dedupe findings without including snippets, values, AST nodes or parser error messages.
  const unique = [...new Map(findings.map(f => [JSON.stringify(f), f])).values()];
  return { version: 1, status: unique.length ? 'blocked' : 'passed_targeted_static_checks', counts, findingCount: unique.length, findings: unique };
}

export function main() {
  try {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 8 * MAX_SOURCE_BYTES }).split('\0').filter(Boolean);
    const report = scanRepository(root, tracked);
    console.log(JSON.stringify(report, null, 2));
    return report.findingCount ? 1 : 0;
  } catch {
    console.error(JSON.stringify({ status: 'blocked', rule: 'SCAN_EXECUTION_FAILED' }));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
