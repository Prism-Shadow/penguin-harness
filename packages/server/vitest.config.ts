/**
 * Vitest config for the server: platform-aware deadlines, and a shared module registry.
 *
 * The deadlines mirror core's rationale: these tests build full app instances over real
 * SQLite files and Agent State trees, and the Windows CI runners' I/O variance (Defender
 * first-touch scans, slow handle release) pushes individually fast tests and cleanup hooks
 * past the 5s/10s defaults — a different file on each run. Larger deadlines change nothing
 * for passing tests. Linux CI also boots packaged libraries under coverage; repeated boots
 * cross five seconds in different suites from run to run. Local POSIX keeps the defaults. The
 * hook timeout matters here specifically: `cleanup()` removes the whole test root, and on
 * win32 that rm can legitimately take retries (see helpers.ts). On Linux CI every worker boots
 * its first app, often in a `beforeAll`, at the same moment as the others and with nothing
 * loaded yet: with a worker on each vCPU that boot can pass 10 s. macOS is deliberately left
 * at the default, as is local Linux: a hook that blows this deadline on macOS has so far meant a
 * test leaking an open connection into `server.close()`, which a larger number only delays.
 *
 * `isolate: false` lets a worker reuse its module registry across the files it runs instead
 * of discarding it after each one. Every file here imports the whole app graph, core's
 * bundle included, so evaluating that graph once per file rather than once per worker
 * dominated the suite's wall clock; sharing it also drops fork spawns from one per file to
 * one per worker, which is worth more on the Windows runner than anywhere else.
 * What makes it safe: no file in this suite mocks a module — `vi.mock` would leak into
 * every later file in the same fork, which `test/isolation.test.ts` guards against — the
 * few that mutate `process.env` save and restore it (TZ through test/helpers/time-zone.ts:
 * deleting TZ does not move a Windows process back to its own zone), and files inside a worker
 * still run one at a time. The pool stays `forks` for that last reason: `process.env` is
 * per-process, so a thread pool would let those env-mutating files race each other.
 *
 * `retry` on win32 mirrors core's: real SQLite files and full app trees against a runner
 * whose I/O stalls at a measurable rate, retried per test rather than by re-running the
 * job. Linux keeps 0. What it does NOT cover is a failure with no failing test — a pool
 * teardown crash — which ci.yml absorbs with one retry of the whole command instead.
 *
 * macOS is retried once too: terminal-stream.test.ts drives a real pty and asserts on what
 * came back through it, and that assertion has lost the race on the macOS runner. A retry
 * only rescues a test whose attempts are independent, which constrains what a retried file
 * may read from its own file scope: a test that consults an accumulator an earlier attempt
 * appended to retries into a different — and certain — failure.
 *
 * `restoreMocks` makes the spy half of that mechanical rather than a reading of the suite:
 * a `vi.spyOn` whose inline `mockRestore()` is skipped by a failing assertion above it
 * would otherwise stay installed for every later file in the same worker.
 *
 * `--shard` deals files by their measured Windows durations rather than by a hash of the path
 * (test/setup/weighted-shards.ts, weights in test/shard-weights.json).
 */
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { coverageConfigDefaults, defineConfig } from "vitest/config";
import { WeightedShards } from "./test/setup/weighted-shards";

/**
 * Workers: one per CPU on macOS and Linux, at most four; two on Windows. The macOS runner's three
 * vCPUs are three cores: three workers ran the suite there in 96 s (two: 114–171 s). On the Linux
 * runner's four vCPUs a quarter of the suite took 230 s with two workers, 155 with three and 123
 * with four, its summed test time the same (412, 407, 415 s; 2026-12-30): the tests mostly wait.
 * On Windows a third worker nearly doubled every file's time for no shorter shard.
 *
 * `maxWorkers` is the only worker knob: vitest 4 replaced tinypool with its own pool and dropped
 * `minWorkers`, which under vitest 3 kept tinypool from terminating an idle worker and failing a
 * run after every file had passed.
 */
const WORKERS = process.platform === "win32" ? 2 : Math.max(1, Math.min(4, availableParallelism()));

export default defineConfig({
  // The browser suites that boot the App load the browser-automation plugin from its sources
  // (test/builtin-browser/plugin.ts), which reach this package through its published face; a
  // package cannot resolve its own name, so the two subpaths point at their sources. The
  // workspace packages point at their sources for a different reason: each ships to this
  // package as an injected snapshot — a file: copy under .pnpm, not a symlink into its
  // sources — so left to node resolution, their dist runs under the raw Node loader beside
  // the run's module graph, and every workspace package they import is a second physical
  // copy under .pnpm too. Shared state and identity then split in two: the plugin library
  // host the setup file names (test/setup/library-host.ts) is invisible to that copy, the
  // fixture libraries the tests push are invisible to the library the routes hold, and the
  // error classes the routes catch never match the instances the library throws. Pointing
  // the imports at the sources keeps the whole domain — the libraries, core, and hmr's
  // manifest — on the run's one module graph, where the symlinked workspace packages
  // already are. core's non-mirroring subpaths are pinned to their files before the
  // bare name: the entries match in order, and the bare name would otherwise swallow them
  // into src/plugin-index and src/model-connection, which do not exist.
  resolve: {
    alias: [
      {
        find: /^@prismshadow\/penguin-server\/plugin$/,
        replacement: fileURLToPath(new URL("./src/plugin/index.ts", import.meta.url)),
      },
      {
        find: /^@prismshadow\/penguin-server\/api$/,
        replacement: fileURLToPath(new URL("./src/api/types.ts", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-platform",
        replacement: fileURLToPath(new URL("../../library/platform/src", import.meta.url)),
      },
      ...Object.entries({
        "plugin-index": "plugin/index-document",
        "usage-cost": "state/usage-cost",
        "pricing-table": "state/pricing-table",
        "project-config": "state/project-config",
        paths: "state/paths",
        "agent-vault": "state/agent-vault",
        trace: "trace/index",
        "model-connection": "state/model-connection",
        "plugin-categories": "plugin/category-manifest",
        "context-limits": "llm/context-limits",
        "model-registry": "llm/model-registry",
        state: "state/index",
        "plugin-host": "plugin/host",
        "atomic-write": "internal/atomic-write",
        version: "internal/version",
      }).map(([key, file]) => ({
        find: `@prismshadow/penguin-core/${key}`,
        replacement: fileURLToPath(new URL(`../core/src/${file}.ts`, import.meta.url)),
      })),
      {
        find: "@prismshadow/penguin-core",
        replacement: fileURLToPath(new URL("../../packages/core/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-hmr",
        replacement: fileURLToPath(new URL("../../packages/hmr/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-ui/chat-markdown",
        replacement: fileURLToPath(
          new URL("../../packages/ui/src/markdown/index.ts", import.meta.url),
        ),
      },
      {
        find: "@prismshadow/penguin-ui/pack-rules",
        replacement: fileURLToPath(
          new URL("../../packages/ui/src/testing/pack-rules.ts", import.meta.url),
        ),
      },
      {
        find: "@prismshadow/penguin-ui",
        replacement: fileURLToPath(new URL("../../packages/ui/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-theme-pack",
        replacement: fileURLToPath(new URL("../../packages/theme-pack/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-agent",
        replacement: fileURLToPath(new URL("../../library/agent/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-agent-api",
        replacement: fileURLToPath(new URL("../../library/agent-api/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-auth",
        replacement: fileURLToPath(new URL("../../library/auth/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-cli",
        replacement: fileURLToPath(new URL("../../library/cli/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-db",
        replacement: fileURLToPath(new URL("../../library/db/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-http",
        replacement: fileURLToPath(new URL("../../library/http/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-log",
        replacement: fileURLToPath(new URL("../../library/log/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-machine",
        replacement: fileURLToPath(new URL("../../library/machine/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-messaging",
        replacement: fileURLToPath(new URL("../../library/messaging/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-model",
        replacement: fileURLToPath(new URL("../../library/model/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-observability",
        replacement: fileURLToPath(new URL("../../library/observability/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-organization",
        replacement: fileURLToPath(new URL("../../library/organization/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-plugin",
        replacement: fileURLToPath(new URL("../../library/plugin/src", import.meta.url)),
      },
      {
        find: /^@prismshadow\/penguin-library-principal$/,
        replacement: fileURLToPath(
          new URL("../../library/principal/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@prismshadow/penguin-library-project",
        replacement: fileURLToPath(new URL("../../library/project/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-rescue",
        replacement: fileURLToPath(new URL("../../library/rescue/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-scope",
        replacement: fileURLToPath(new URL("../../library/scope/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-session",
        replacement: fileURLToPath(new URL("../../library/session/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-setting",
        replacement: fileURLToPath(new URL("../../library/setting/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-sys",
        replacement: fileURLToPath(new URL("../../library/sys/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-trace",
        replacement: fileURLToPath(new URL("../../library/trace/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-workbench",
        replacement: fileURLToPath(new URL("../../library/workbench/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-workspace",
        replacement: fileURLToPath(new URL("../../library/workspace/src", import.meta.url)),
      },
    ],
    // The moved domain services live in workspace packages whose injected copies carry their
    // own node_modules: without this, a library import of core evaluates a second copy beside
    // the one the test setup names the plugin library's host on, and the two copies' module
    // state (the named host, the kernel's interface tables) stops being shared.
    dedupe: ["@prismshadow/penguin-core"],
  },
  test: {
    server: {
      deps: {
        // Staged/installed library app-plugins (`@prismshadow/penguin-library-*/dist/*.js`,
        // whether flat-staged or installed under `<root>/plugins/node_modules/`) are already
        // self-contained esbuild ESM bundles. Keep them external so Vite's SSR runner never
        // transforms pre-bundled `dist/*.js` files (which both balloons worker heap and bypasses
        // Node's native ESM `registerHooks` cache-busting on hot reload). Keep the `inline` rules
        // below scoped to workspace `node_modules` copies, excluding `<root>/plugins/node_modules/`.
        external: [/@prismshadow[/\\]penguin-library-[^/\\]+[/\\]dist[/\\].*\.js(?:\?|$)/],
        // The setting domain library (an externalized node_modules package) imports the
        // theme-pack and the UI package's pack rules, whose package exports are TypeScript
        // sources; left external, the run's Node loader reaches them and refuses the
        // extension. Inlining the libraries lets vite transform the chain the way it
        // transforms this package's own imports. The project and model domain libraries
        // join them for a second reason: their sources import core, and an externalized
        // package's imports are resolved by Node — which finds core inside the injected
        // copy's own node_modules, a second core evaluation whose module state (the named
        // plugin library host, the kernel's interface tables) the setup file's naming on
        // the vite-resolved copy never reaches. Inline puts those imports back through
        // vite's resolver, whose dedupe entry below keeps one core copy.
        inline: [
          /(?:^|(?<!plugins[/\\])node_modules[/\\])@prismshadow[/\\]penguin-library-setting/,
          /(?:^|(?<!plugins[/\\])node_modules[/\\])@prismshadow[/\\]penguin-library-project/,
          /(?:^|(?<!plugins[/\\])node_modules[/\\])@prismshadow[/\\]penguin-library-model/,
          /@prismshadow\/penguin-theme-pack/,
          /@prismshadow\/penguin-ui/,
        ],
      },
    },
    environment: "node",
    maxWorkers: WORKERS,
    sequence: { sequencer: WeightedShards },
    isolate: false,
    restoreMocks: true,
    testTimeout:
      process.platform === "win32"
        ? 30_000
        : process.platform === "linux" && process.env.CI
          ? 10_000
          : 5_000,
    hookTimeout:
      process.platform === "win32" || (process.platform === "linux" && process.env.CI)
        ? 30_000
        : 10_000,
    retry: process.platform === "win32" ? 2 : process.platform === "darwin" ? 1 : 0,
    // Everything a run writes under the OS temp directory stays in one directory of its own,
    // which teardown reports on and removes; every file sweeps the temp roots it was handed.
    globalSetup: ["test/setup/run-temp-dir.ts"],
    setupFiles: ["test/setup/temp-roots.ts", "test/setup/library-host.ts"],
    // `vitest run --coverage` maps every file under src/, loaded by a test or not, and the
    // domain library sources the server compiles in (outside this package's root, so
    // coverage must be allowed to collect them).
    coverage: {
      provider: "v8",
      include: ["src/**", "../../library/*/src/**"],
      exclude: [...coverageConfigDefaults.exclude, "**/library/*/src/web/**"],
      allowExternal: true,
      // CI uploads these even after a failure; preserve the diagnostics for that run.
      reportOnFailure: true,
    },
  },
});
