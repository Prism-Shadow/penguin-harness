import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// The suites exercise sources that read three siblings at runtime — the HTTP domain's error
// shapes, the messaging domain's api-key masking and the agent domain's workbench dirs and
// ids. The aliases resolve each sibling to its TypeScript sources instead of a built copy,
// so the test run reads them directly; typecheck maps the same subpaths through the
// package's tsconfig paths.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-agent",
        replacement: fileURLToPath(new URL("../agent/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-http",
        replacement: fileURLToPath(new URL("../http/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-observability",
        replacement: fileURLToPath(new URL("../observability/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-messaging",
        replacement: fileURLToPath(new URL("../messaging/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-scope",
        replacement: fileURLToPath(new URL("../scope/src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    setupFiles: ["./test/setup/library-host.ts"],
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    exclude: [...configDefaults.exclude, "src/web/**"],
  },
});
