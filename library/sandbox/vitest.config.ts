/**
 * Vitest config for the sandbox package's own run (the moved session-sandbox suite in test/).
 *
 * The suite boots full app instances: helpers.ts and the graph it evaluates are the server
 * test suite's, reached by alias instead of by copy. The workspace packages point at their
 * sources for two reasons. Each ships to its consumers as an injected snapshot — a file: copy
 * under .pnpm, not a symlink into its sources — so left to node resolution, a package whose
 * dist is not built refuses to load at all, and one whose dist is built runs beside the run's
 * module graph, where shared state and identity split in two: the plugin library host the
 * setup file names (packages/server/test/setup/library-host.ts) is invisible to that copy,
 * and the error classes the graph throws never match the instances a snapshot copy raises.
 * Pointing the imports at the sources keeps the whole domain — the libraries, core, and hmr's
 * manifest — on the run's one module graph. The domain libraries the graph needs but this
 * package does not depend on (db, plugin, and the rest) resolve through the same aliases, so
 * the package.json carries no dependency on them and the workspace graph stays one-way — the
 * db package's own run established that shape. String aliases match subpaths too, so the bare
 * names cover every `…/sub` import. core's two non-mirroring subpaths are pinned to their
 * files before the bare name: the entries match in order, and the bare name would otherwise
 * swallow them into files that do not exist. The package's own name needs the alias too — a
 * package cannot resolve itself — and `@prismshadow/penguin-server/test-helpers` is the
 * server suite's helpers.ts under the name the moved test imports it by (the web suite's
 * test-only alias established that shape; it is not a package export).
 *
 * The deadlines budget win32 the way the server's own run does: these tests build full app
 * instances over real SQLite files, and the Windows CI runners' I/O variance pushes
 * individually fast tests and cleanup hooks past the 5s/10s defaults. Larger deadlines change
 * nothing for passing tests; POSIX keeps the defaults to fail fast during local development.
 *
 * The setup files are the server suite's, by relative path: the temp directory the run writes
 * into (run-temp-dir), the per-file temp-root sweep (temp-roots), and the plugin library host
 * naming (library-host) — the boot environment the suite ran in inside the server's run.
 */
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const here = (spec: string) => fileURLToPath(new URL(spec, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-core/plugin-index": here(
        "../../packages/core/src/plugin/index-document.ts",
      ),
      "@prismshadow/penguin-core/model-connection": here(
        "../../packages/core/src/state/model-connection.ts",
      ),
      "@prismshadow/penguin-core": here("../../packages/core/src"),
      "@prismshadow/penguin-hmr": here("../../packages/hmr/src"),
      "@prismshadow/penguin-ui/chat-markdown": here("../../packages/ui/src/markdown/index.ts"),
      "@prismshadow/penguin-ui/pack-rules": here("../../packages/ui/src/testing/pack-rules.ts"),
      "@prismshadow/penguin-ui": here("../../packages/ui/src"),
      "@prismshadow/penguin-theme-pack": here("../../packages/theme-pack/src"),
      "@prismshadow/penguin-library-agent": here("../../library/agent/src"),
      "@prismshadow/penguin-library-agent-api": here("../../library/agent-api/src"),
      "@prismshadow/penguin-library-auth": here("../../library/auth/src"),
      "@prismshadow/penguin-library-benchmark": here("../../library/benchmark/src"),
      "@prismshadow/penguin-library-cli": here("../../library/cli/src"),
      "@prismshadow/penguin-library-db": here("../../library/db/src"),
      "@prismshadow/penguin-library-http": here("../../library/http/src"),
      "@prismshadow/penguin-library-machine": here("../../library/machine/src"),
      "@prismshadow/penguin-library-messaging": here("../../library/messaging/src"),
      "@prismshadow/penguin-library-model": here("../../library/model/src"),
      "@prismshadow/penguin-library-observability": here("../../library/observability/src"),
      "@prismshadow/penguin-library-organization": here("../../library/organization/src"),
      "@prismshadow/penguin-library-plugin": here("../../library/plugin/src"),
      "@prismshadow/penguin-library-project": here("../../library/project/src"),
      "@prismshadow/penguin-library-session": here("../../library/session/src"),
      "@prismshadow/penguin-library-setting": here("../../library/setting/src"),
      "@prismshadow/penguin-library-trace": here("../../library/trace/src"),
      "@prismshadow/penguin-library-workbench": here("../../library/workbench/src"),
      "@prismshadow/penguin-library-workspace": here("../../library/workspace/src"),
      "@prismshadow/penguin-library-sandbox": here("./src"),
      "@prismshadow/penguin-server/test-helpers": here("../../packages/server/test/helpers.ts"),
    },
    // The graph's one core copy, whichever package's tree imports it: without this an
    // injected copy's own node_modules answers with a second core evaluation, whose module
    // state (the named plugin library host, the kernel's interface tables) splits in two.
    dedupe: ["@prismshadow/penguin-core"],
  },
  test: {
    environment: "node",
    exclude: [...configDefaults.exclude, "src/web/**"],
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    globalSetup: ["../../packages/server/test/setup/run-temp-dir.ts"],
    setupFiles: [
      "../../packages/server/test/setup/temp-roots.ts",
      "../../packages/server/test/setup/library-host.ts",
    ],
  },
});
