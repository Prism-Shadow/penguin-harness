# Backward compatibility in this batch

- **Date:** 2026-11-29
- **Type:** process
- **Scope:** `server`
- **PR:** [#1974](https://github.com/Prism-Shadow/penguin-harness/pull/1974)

[中文版](2026-11-29-backward-compatibility.zh.md)

The compatibility of [rsi-workbench 0.2.1](2026-11-29-rsi-workbench-0-2-1.md) is recorded here
once.

## The `.seeded` markers written before 0.2.1

From 0.2.1 the Self-Evolution Workbench's `.seeded` marker records the seed set's version and every
seed id written, `{ seedsVersion, ids }`, so a later version can add the seeds a data folder never
had. Two older forms are on disk:

- **`{ seededAt, placed, kept }`**, written by the 0.2.0 workbench's first load: on every Agent whose
  workbench loaded on a harness build since
  [#1899](https://github.com/Prism-Shadow/penguin-harness/pull/1899), the default Agent of each
  Project created on such a build above all.
- **`{ migratedAt }`**, written by the harness's upgrade migration
  (`packages/server/src/services/rsi-workbench-migration.ts`) beside the Benchmarks it moved into
  the default Agent's workbench data: on the default Agent of each 0.2.19 or 0.2.20 Project.

The 0.2.1 handler (`lib/legacy-seeds.ts` in the plugin) reads either one, and any marker that is not
the new form, as **seeded at the 0.2.0 set**: its 19 ids, the example and the 18 built-in
Benchmarks of 0.2.0, count as written. So an upgraded Agent gets none of them again (a deleted one
included, and `penguinharness-benchmark-biomedical-repeated-measures` stays where it is), and it
still gets any seed a later version adds. Its marker is rewritten in the new form the next time the
seeds are written. The harness migration keeps writing `{ migratedAt }`, which reads the same way.

An Agent's workbench copy moves to 0.2.1 when its plugin card's update is applied; until then it
keeps its 0.2.0 handler, which never seeds again once it finds any marker.

## Scope

Every data root, on the Agents whose workbench copy runs 0.2.1.

## What you need to do

Nothing.

## Lifetime

Until 1.0. Whoever prepares 1.0 removes `workbenches/benchmark/lib/legacy-seeds.ts` and its one use
in `lib/seed-marker.ts` from `@penguinharness/rsi-workbench`, with their tests, and moves the
harness's pin. After that, a marker still in an old form no longer reads as seeded at the 0.2.0
set.
