# The Self-Evolution Workbench seeds its Benchmarks into its data folder from one archive

- **Date:** 2026-11-29
- **Type:** fix
- **Scope:** `server`, `cli`, `desktop`, `landing`, `ui-gallery`, `docs`
- **PR:** [#1974](https://github.com/Prism-Shadow/penguin-harness/pull/1974)

[中文版](2026-11-29-rsi-workbench-0-2-1.zh.md)

The built-in plugin `@penguinharness/rsi-workbench` moves to
[0.2.1](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/releases/tag/v0.2.1)
([PRFC-0036](https://github.com/Prism-Shadow/penguin-harness-design/pull/635)). Its workbench
folder, which every new Project copies into the default Agent's Agent State, commits and compiles,
drops from 499 files to 44.

## Details

- The seeds travel as one text archive in the workbench folder (`seeds.json.gz.b64`, 47 KB) and
  are written into the workbench's data folder on load, every path checked as a zip import's is.
  They no longer pass through the Agent State or its git history.
- The `.seeded` marker records the seed set's version and the ids written. A later plugin version
  writes only the seeds a data folder never had. It never writes over a Benchmark that is there,
  and a deleted seed stays deleted. A later version of a seed you have shows an update icon on its
  card. Applying it replaces the Benchmark, and its evaluation records, through the overwrite
  import, which still refuses a Benchmark that is being evaluated.
- The built-in Benchmarks are PenguinHarness Benchmark Sec A–E and GDPEVO Essential's six
  Train/Test pairs, beside the example. `penguinharness-benchmark-biomedical-repeated-measures` is
  no longer shipped: new Projects do not get it, and a copy an Agent already has stays. The landing
  page's benchmark families drop Biomedicine.
- The TOML and YAML parsers are bundled `.js` files that the handler loads at run time, so the
  server no longer type-checks or emits 88 vendored TypeScript files on every load. The workbench
  folder holds no `*.d.ts`, which a desktop build would leave out.
- The handler reads and writes nothing through a link in its data folder (`.seeding/`, `.seeded`,
  a manifest, a scoreboard, an exported file).
- The gallery and the landing page read the seeds from the package's `seeds/` instead of the
  workbench folder.
- The packed desktop app's check (`packages/desktop/scripts/verify-packed-cli.mjs`) also confirms
  that every built-in plugin's workbench folders arrive whole, since electron-builder leaves out
  some files (every `*.d.ts`) of the plugins it packs.
- The old seed markers are read until 1.0; see
  [backward compatibility](2026-11-29-backward-compatibility.md).
