# Self-Evolution Workbench UI patch

[rsi-workbench-v0.2.1.patch](./rsi-workbench-v0.2.1.patch) applies to
[Prism-Shadow/penguin-harness-rsi-platform v0.2.1](https://github.com/Prism-Shadow/penguin-harness-rsi-platform/tree/v0.2.1)
at `e7f50c2197da0d3d1581df98c36a883bcf9d551d`. This is the source for
the separately released `@penguinharness/rsi-workbench` package. The patch
changes the benchmark list, evaluation layout, chart and English and Chinese
copy. It also adds list regression tests.

## Apply and verify

Start at the root of this harness checkout. Use a fresh directory for the
upstream checkout. The checks below were run with Node 26.15.0 and pnpm 11.18.0.

```sh
patch="$PWD/patches/upstream/rsi-workbench-v0.2.1.patch"
git clone --depth 1 --branch v0.2.1 https://github.com/Prism-Shadow/penguin-harness-rsi-platform.git ../rsi-ui-check
cd ../rsi-ui-check
git apply --check "$patch"
git apply "$patch"
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec tsc --noEmit -p tsconfig.ui.json
pnpm exec vitest run test/ui
pnpm exec vite build
```

The build writes `workbenches/benchmark/ui/`. To compare against the
released UI, use the same data for both builds. In a browser test of the
harness UI gallery's benchmark and benchmark-detail fixtures, serve the
built HTML and assets from the workbench's existing URL prefix. Preserve
the gallery bridge and fixture API responses.

1. Check the guide on an empty list. Add a benchmark and verify that the
   guide disappears.
2. At 320 and 390 pixels, check draft, building and failed cards. Status
   text and available actions should fit below the title without overlapping
   the description.
3. Open a benchmark with multiple evaluations. Check that the time and
   score fit on screen together and that tapping a row opens its details.
   Widen the frame to check the full table and chart legend.
4. Repeat in English and Chinese, with light and dark themes. Check the
   benchmark names, model labels, status text and action labels.

## Release

The harness does not apply this patch during installation. Existing installs
keep the official build. Once upstream publishes these changes, update the
workbench release URL in the CLI, desktop, server and UI gallery packages,
refresh the lockfile, repeat the checks against the published build and
remove this patch.
