/**
 * Vitest config: node environment, no DOM. Tests drive the app's logic, its stores and the
 * components that render to static markup; e2e/ (Playwright, `test:e2e`) is excluded.
 * Kept separate from vite.config.ts: vitest's bundled vite 5 types conflict with this package's vite 7
 * plugin types, and tests don't need the plugin anyway. CI runs the suite in two halves, one job
 * each (`--shard=1/2`, `--shard=2/2`: scripts/ci-plan.mjs).
 */
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { configDefaults, defineConfig, type Plugin } from "vitest/config";
import { libraryWebAliases } from "./vite.config";

/**
 * A path in vite's spelling: forward slashes on every OS. vite hands `resolveId` its importers
 * that way (`C:/…/src/api/client.ts` on Windows), while node:path answers with backslashes
 * there, so the two are compared only after both are spelled alike — compared raw, no importer
 * on Windows ever looked like the app's, and every suite ran without its socket. `comparable`
 * also reads a drive letter in either case, as Windows does.
 */
const slashed = (path: string): string => path.replaceAll("\\", "/");
const comparable = (path: string): string =>
  slashed(path).replace(/^[A-Za-z]:/, (drive) => drive.toLowerCase());
const here = dirname(fileURLToPath(import.meta.url));
/** The app's socket module, the stand-in a node suite runs in its place, and the app itself. */
const appSource = `${comparable(resolve(here, "src"))}/`;
const socketModule = comparable(resolve(here, "src/api/socket.ts"));
const socketStandIn = slashed(resolve(here, "test/socket-stand-in.ts"));

/**
 * The app has one transport for its API calls now: everything but the runtime's own paths is a
 * call on `apiSocket` (src/api/client.ts), and the socket queues a call it cannot send yet. Off
 * a page there is no socket to be had — Node has no WebSocket — so the app's own imports of its
 * socket module are pointed at test/socket-stand-in.ts: the real module, with a socket a node
 * host can have. Only the app's imports: a test file still imports `src/api/socket` itself, so
 * api-socket.test.ts drives the real client, and a suite that wants to stand in for the socket
 * mocks `test/socket-stand-in` — one module, one seam.
 */
const socketStandInPlugin: Plugin = {
  name: "socket-stand-in",
  enforce: "pre",
  resolveId(source, importer) {
    if (importer === undefined) return null;
    const from = comparable(resolve(importer.split("?")[0]!));
    if (!from.startsWith(appSource)) return null;
    const wanted = comparable(resolve(dirname(from), source));
    if (wanted !== socketModule && `${wanted}.ts` !== socketModule) return null;
    return socketStandIn;
  },
};

/**
 * Test-only aliases, on top of the app build's table: a moved half's test reads the host's test
 * helpers and the socket stand-in through the app's package name, never through a fragile
 * relative path out of the library tree. The leaf seams (reply-link, sse, machines) are what a
 * moved suite mocks: a vi.mock of the app package name only rewrites the test's own import, so
 * the mock has to name the leaf file for the whole transformed graph to see it.
 */
const testOnlyAliases = [
  {
    find: /^@prismshadow\/penguin-web\/test-helpers\/(.*)$/,
    replacement: fileURLToPath(new URL("./test/helpers/$1", import.meta.url)),
  },
  {
    find: /^@prismshadow\/penguin-web\/test\/socket-stand-in$/,
    replacement: socketStandIn,
  },
  {
    find: /^@prismshadow\/penguin-web\/test\/reply-link$/,
    replacement: fileURLToPath(new URL("./src/lib/reply-link.ts", import.meta.url)),
  },
  {
    find: /^@prismshadow\/penguin-web\/test\/sse$/,
    replacement: fileURLToPath(new URL("./src/api/sse.ts", import.meta.url)),
  },
  {
    find: /^@prismshadow\/penguin-web\/test\/machines$/,
    replacement: fileURLToPath(new URL("./src/state/machines.tsx", import.meta.url)),
  },
  {
    find: /^@prismshadow\/penguin-web\/test\/ui-strings$/,
    replacement: fileURLToPath(new URL("./src/older-plugins/strings.ts", import.meta.url)),
  },
  {
    find: /^@prismshadow\/penguin-web\/test\/plugin-host$/,
    replacement: fileURLToPath(new URL("./src/web-app/plugin-host.ts", import.meta.url)),
  },
];

export default defineConfig({
  // The library web halves' faces resolve to their TypeScript source, like the app build's
  // (vite.config.ts, which owns the table; keep the two in step through that export).
  // dedupe, like the app build's: the moved suites render components whose react and react-dom
  // resolve through their own package trees, and without it those trees answer with a second
  // copy — a react-dom the test's own mock never sees, and two portals of one renderer.
  resolve: {
    alias: [...libraryWebAliases, ...testOnlyAliases],
    dedupe: ["react", "react-dom", "@prismshadow/penguin-ui", "@prismshadow/penguin-web-plugin"],
  },
  plugins: [socketStandInPlugin],
  test: {
    environment: "node",
    // Kubai's React binding stays a Node dependency; a module hook points its
    // `kubai-icons/runtime` import at the app's shim (src/lib/kubai-runtime.js), as the app's
    // alias does (test/module-hooks.mjs). The same hook reads it, Lucide, Base UI and the kit's
    // calendar, some 13,000 modules, from bundles that the global setup makes before the first suite.
    // Another version of one has another store path, so another bundle; `vi.mock` answers before the
    // hook is asked, so a mocked one stays mocked (test/package-bundles.test.ts).
    globalSetup: [fileURLToPath(new URL("./test/package-bundles.mjs", import.meta.url))],
    // Node 25 and later define their own `localStorage` global, which is `undefined` without
    // `--localstorage-file`; vitest's jsdom environment leaves a global Node already has alone,
    // so every jsdom suite would read that one instead of jsdom's. Turned off, the name is
    // jsdom's again (the flag exists from Node 22.4, so the CI's Node 24 takes it too).
    execArgv: [
      "--no-experimental-webstorage",
      "--import",
      fileURLToPath(new URL("./test/module-hooks-register.mjs", import.meta.url)),
    ],
    // The scroll-driven component tests simulate a run of animation frames over a tall trace;
    // under a loaded CI runner (the import pass alone can take minutes) the default 5 s has let
    // a passing test time out. A larger deadline changes nothing for passing tests.
    testTimeout: 15_000,
    // Dynamic `await import(...)` in `beforeAll` (e.g. dock-state.test.ts) shares the same
    // cold-import load on hosted Windows runners, where the default 10 s hook deadline flakes.
    hookTimeout: 30_000,
    include: [
      "test/**/*.test.{ts,tsx}",
      "src/features/*/test/**/*.test.{ts,tsx}",
      "../../library/terminal/src/web/test/**/*.test.{ts,tsx}",
      "../../library/*/src/web/test/**/*.test.{ts,tsx}",
      "../../plugins/*/test/web/**/*.test.{ts,tsx}",
    ],
    // The build-time Base UI patches are tested against the transformed modules by their own
    // config (vitest.patches.config.ts); inlining all of Base UI here would slow every suite.
    exclude: [...configDefaults.exclude, "test/base-ui-patches/**"],
    // Every vi.stubGlobal (fetch, localStorage, …) is undone before the next test starts.
    unstubGlobals: true,
    // `vitest run --coverage`: branch and line coverage of the app's own source, including the
    // library web halves it compiles in (their moved feature code stays reported). The halves
    // sit outside this package's root, and the coverage provider drops out-of-root files before
    // include patterns apply, so the patterns alone would never match them; admit them here.
    coverage: {
      provider: "v8",
      include: ["src/**", "../../library/*/src/web/**"],
      allowExternal: true,
    },
  },
});
