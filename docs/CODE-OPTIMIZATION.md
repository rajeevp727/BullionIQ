# Post-MVP code optimization

Baseline: Feature54 PR #75 merged as 965f9e8e839e2db648043e333d06b8575a7061fc, 300 automated tests passed, four CI workflows passed, frontend build 1.15 s. Roadmap completed; production acceptance separate.

## OPT-01 — Hot paths (Feature55)
- Replace repeated pending-ID array membership scans with Set membership: expected O(n+m) merge lookup work instead of O(n*m), excluding existing sort.
- Separate portfolio filtering/sorting from pagination; page changes reuse sorted results. Skip text search for empty query, reuse locale formatters, memoize chart geometry and monthly progress, eliminate per-purchase accumulator allocation.
- Batch alert history evaluation and simulated delivery into one serialized read and at most one atomic replacement per account per run. Existing individual transition methods retained. No external sends.
- Bounded 64-stripe account locks permit independent JSON account operations to overlap; same-account revisions remain serialized. File writes use async handles; durable flush retained. Single API process only; stripe collisions possible.
- Regression tests cover 5000-record merge and portfolio, alert read counts/no-op rewrite/restart, and 80 concurrent accounts with backups. CI pending.

## Next audit areas
OPT-02: market history traversal and collector atomicity; verify numerical equivalence.
OPT-03: account synchronization failure recovery, uncertain restores and pending markers; preserve existing data.
OPT-04: dependency reproducibility, build size and performance budget, documentation and final regression.
No claimed speedup percentage before measurement. Browser runtime profiling waived/not measured; live load testing and actual hosting cost remain unverified.

15 Dec 2026: OPT-01 PR #76 merged as 5752b6a001c71a071b335f06f005738fcb3e22fa; CI 49467475253, 49467475462, 49467475357, 49467475421 passed.

## OPT-02 — Market aggregation and storage (Feature56)
Calculate the 7/30/90-observation and calendar-month averages in one traversal, preserving ascending summation order, high/low and existing signal thresholds. Use same-directory atomic replacement for market files and skip byte-identical writes. Serialize observation imports within the worker process, retaining existing validation and ordering. Two regression groups cover exact reference aggregate equivalence across calendar boundaries, concurrent imports, retry after rejection, unchanged file identity and temporary-file cleanup. CI pending. Cross-process writer coordination and transactional publication of the observation/report pair are not provided; no measured latency gain claimed.

15 Dec 2026: OPT-02 PR #77 merged as e6316b43d2ba03ffa2c6b1bfb1dc48afa5beff32; CI 49467746332, 49467746274, 49467746305, 49467746198 passed.

## OPT-03 — Synchronization recovery (Feature57)
Journal account edits and pending markers before applying them; interrupted writes require sign-in recovery before further edits. Mark uncertain backup restore before network PUT, block edits/retries and recover by validated server GET on sign-in. Include recovery markers in private export. Three regression groups exercise interrupted writes, quota rejection and restore edit guard. CI pending. Journal temporarily duplicates ledger storage, cross-tab coordination remains unsupported, legacy migration and post-sync acknowledgments are not journaled by this change. No browser acceptance claimed.

15 Dec 2026: OPT-03 PR #78 merged as e0c6a44230abd78ba8c7666b98dc69bc94ea37a3; CI 49468361736, 49468361644, 49468361717, 49468361758 passed. 309 tests passed (60 worker, 137 frontend, 112 API), no failures. Build 1.58 s; initial JS 64.70 kB gzip versus baseline 64.06 kB, a small increase from recovery safeguards. No runtime speed improvement inferred from CI build timings.

## OPT-04 — Build performance guard (Feature58)
Add automated gzip asset size budget to existing production build: 72 KiB direct HTML JS entry/preloads, 90 KiB total JS, 6 KiB CSS. Tests exercise exact boundary, missing metrics, oversized assets and entry versus lazy assets. Fresh CI pending. Dependency audit remains enabled; committed npm lockfile still absent, reproducible dependency resolution not certified. Browser timing, actual load/latency and cloud billing remain unmeasured. Budget is a size guard, not a runtime benchmark.
