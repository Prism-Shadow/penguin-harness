import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The suite runs from TypeScript sources without needing the workspace links a fresh
// checkout has not installed yet: every sibling this package's src and test reach is
// aliased to its source, the same rule the server's own suite follows for core and the
// domain libraries. The session runtime subpaths resolve the same way once their slice of
// the server split lands (library/session/src/runtime); until then the files that import
// them cannot collect, and the Coordinator's merge is what makes the suite whole.
export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-core": fileURLToPath(
        new URL("../../packages/core/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-agent-api": fileURLToPath(
        new URL("../agent-api/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-db": fileURLToPath(new URL("../db/src", import.meta.url)),
      "@prismshadow/penguin-library-http": fileURLToPath(new URL("../http/src", import.meta.url)),
      "@prismshadow/penguin-library-messaging": fileURLToPath(
        new URL("../messaging/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-model": fileURLToPath(new URL("../model/src", import.meta.url)),
      "@prismshadow/penguin-library-observability": fileURLToPath(
        new URL("../observability/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-organization": fileURLToPath(
        new URL("../organization/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-plugin": fileURLToPath(
        new URL("../plugin/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-project": fileURLToPath(
        new URL("../project/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-sandbox": fileURLToPath(
        new URL("../sandbox/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-session": fileURLToPath(
        new URL("../session/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-setting": fileURLToPath(
        new URL("../setting/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-trace": fileURLToPath(new URL("../trace/src", import.meta.url)),
      "@prismshadow/penguin-library-workbench": fileURLToPath(
        new URL("../workbench/src", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
  },
});
