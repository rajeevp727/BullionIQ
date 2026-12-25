# F79 — Targeted static security analysis

**No paid scanner, external code upload, production calls or credentials required.** This is an automated, targeted source-security gate, not a comprehensive pentest, commercial SAST equivalence, or proof of absence of vulnerabilities.

## Run and review

- Install pinned dependencies: `npm ci` (the existing resolved Babel parser is now an explicit development dependency; no new package/version in the lock graph).
- `npm run verify:static-security` from a complete Git checkout. A fail-closed report covers tracked production JavaScript/JSX, .NET source inventory, Android Java/manifest, workflows and text credential formats. It prints only relative paths, rule IDs and line numbers, never snippets, matched credentials or parser errors. Find and fix all reported issues before merge. Missing scan categories, malformed JS and unreadable/unsafe sources fail the gate.
- `dotnet build apps/api/BullionIQ.Api.csproj --configuration Release` uses SDK analyzers enabled during build, with selected CA security rules set to error in `apps/api/.editorconfig` for unsafe deserialization, SQL command handling, weak cryptography, certificate validation and TLS/security configuration. Do not suppress or disable the gate to merge.
- `npm test` exercises positive and negative synthetic fixtures, including injection sinks, credential redaction, manifest policy, CI permissions, unsafe paths and missing inventory. Full application CI also runs web build and API regression; the existing dependency audit remains a separate software-composition-analysis control.
- Android lint already runs in the existing APK pipeline when Android files change; F79 adds conservative source checks (no WebView/JS bridge, TLS overrides, cleartext or backups). It does not replace Android lint or physical-device/OAuth checks.

The static source scanner uses the installed Babel AST to detect direct dynamic evaluation, string timers, raw DOM/React HTML sinks, direct TLS bypass configuration and common shell execution forms. It also uses narrowly scoped lexical checks for selected high-confidence secret formats, Android and workflow patterns. It scans tracked text source/config/docs/test files (not generated public market data or the dependency lock), and excludes test files from production JS AST rules. No history scan, arbitrary language support, deep taint/alias analysis, full credential inventory, complete YAML/Java semantic analysis, supply-chain guarantees or runtime testing is claimed. A clean report is evidence of these specific checks only. Review new sinks and rule coverage on every security-sensitive change. Report and rotate any actual exposed credential privately; never publish the value.

## Acceptance boundaries

F79 can establish the automated static checks on the tested commit; F80 must add dynamic security verification and F81 must reconcile both with actual external/provider/deployment acceptance. All live integration, actual cost, browser/physical-device and deployment limitations still apply. Existing collection schedule and alert-delivery flags remain unchanged.
