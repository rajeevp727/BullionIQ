# Post-MVP code optimization

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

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

15 Dec 2026: OPT-04 PR #79 merged as ef29fade039e849e4b047b3ae53778e0d4682ce6; CI 49469437525, 49469437589, 49469437546, 49469437498 passed. Verified gzip bytes: initial JS 64700, total JS 73514, CSS 4364, all within budget. Frontend 139 and worker 60 tests passed. Four planned optimization phases merged.

## OPT-05 — Dependency reproducibility follow-up (Feature59)
Generate npm lockfile from actual registry resolution on CI, run audit and clean npm ci against it, retain lockfile artifact for review and committing in a subsequent change. This first step does not yet pin dependencies in Git. Do not claim reproducible builds until the reviewed lockfile is committed and all build/install workflows use it.

## Dependency pinning follow-up (Feature60)
PR #80 merged; generated lockfile artifact 16847205321 imported on this branch. Lockfile v3 has 122 entries; registry URLs and integrity metadata checked. Core CI and dependency audit now use npm ci. Frontend and daily market workflow logs still show npm install; their configuration paths could not be retrieved through available repository search. This PR pins dependencies and verifies core build, not full pipeline standardization. Remaining workflows require follow-up. Temporary import workflow removed before PR.

## Full workflow consistency (Feature61)
Feature60 PR #81 merged as f77867c5499db14f96186f12307438245d555d82 after CI runs 49470562192, 49470562202, 49470562270, 49470562181 passed. Read-only discovery run 49470836399 identified auth-integration.yml and daily-bullion.yml; all three remaining npm install steps now use npm ci. Temporary discovery workflow removed. PR regression CI pending; scheduled live collection is not exercised by PR checks. No changes to 08:00 IST collection or hosting configuration.

15 Dec 2026: Feature61 PR #82 merged as 6b4d57760eba4602152fde1e9e145d4f1be8f5cd; CI 49470970741, 49470970847, 49470971126, 49470970855 passed. All identified workflow install steps now use npm ci.

## Runtime microbenchmarks (Feature62)
Run npm run benchmark on Node 22 with synthetic 5000-record purchase ledger and 7300 market observations. Warm up each operation, record 100 samples, report median/p95/mean; use batches for fast pagination. Validate outputs and compare optimized merge with a simplified array-membership reference (not the exact historical implementation). Core CI publishes JSON artifact. No timing threshold on shared CI runners; not a browser, network, live API or production load benchmark. CI pending.

15 Dec 2026: Feature62 PR #83 merged as 92c2c878d1fdaf643f01f34099d0f9b4f019c29b; CI 49471745781, 49471745718, 49471745766, 49471745621 passed. Downloaded and inspected artifact 16846802573 from exact PR head a3d7e26e747c967594f9b9594487a1f038988f3c. Node v22.23.5 Linux x64; 5000 purchases, 7300 observations, 100 samples per operation.

| Operation | Median ms | P95 ms |
|---|---:|---:|
| Reference array-membership merge | 12.640125 | 13.987156 |
| Optimized account merge | 1.484379 | 1.758943 |
| Portfolio filtering/sorting | 0.512260 | 0.619118 |
| Cached page selection | 0.00021222 | 0.00025037 |
| Portfolio totals | 0.012909 | 0.013520 |
| Two-metal report | 0.274227 | 0.500462 |

Median reference-to-optimized ratio 8.52x (88.26% lower latency). Reference is a simplified array-membership strategy, not the exact historical implementation; measurements are synthetic CPU timings from one CI runner, not production latency or browser rendering. Cached pagination uses batches of 100 operations; sub-microsecond values are approximate. No live deployment or external integrations certified.
