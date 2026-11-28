# Pin the built-in Benchmark repository and ship an allowlist

- **Date:** 2026-11-28
- **Type:** process
- **Scope:** `scripts`
- **PR:** [#1944](https://github.com/Prism-Shadow/penguin-harness/pull/1944)

[中文版](2026-11-28-pin-benchmark-repo.zh.md)

The build fetches `penguin-harness-benchmark` at the commit named in `scripts/benchmarks.lock.json`
instead of the head of `main`, and the cache is keyed by that commit and the include list. The
built-in Benchmarks are the lock file's allowlist: PenguinHarness Sec A to E and the GDPEVO
Essential packages. Other packages in that repository are not staged, and `catalog.json` lists the
same set. The build fails when an include pattern matches no package. `pnpm bump:benchmarks`
rewrites the pin.
