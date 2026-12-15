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
