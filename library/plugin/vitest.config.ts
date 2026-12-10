import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// The tests name this package's own modules through the package name (`…/loader`,
// `…/web-compile`), the way the server suite names them: the package's exports do not carry
// every module a test reads (`web-compile` is reached by the server's bundler, not resolved
// at run time), and a package cannot resolve its own name. The alias points the name at the
// sources, so the whole domain — the test, the modules it imports, and the ports one test
// binds for another to read — stays on one module graph, the same graph the sources' own
// relative imports already sit on.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-plugin",
        replacement: fileURLToPath(new URL("./src", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    exclude: [...configDefaults.exclude, "src/web/**"],
    // The npm-invoking suites (the registry flag's offline wire, the CDN failover's real
    // tarballs) were budgeted by the server's run, whose Windows deadlines this package
    // inherits for them (see library/db/vitest.config.ts); the tests that need longer carry
    // their own timeouts. POSIX keeps vitest's defaults to fail fast.
    testTimeout: process.platform === "win32" ? 60_000 : 5_000,
    retry: process.platform === "win32" ? 1 : 0,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
  },
});
