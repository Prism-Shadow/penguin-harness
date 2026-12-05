import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-core/plugin-index": fileURLToPath(
        new URL("../../packages/core/src/plugin/index-document.ts", import.meta.url),
      ),
      "@prismshadow/penguin-core/model-connection": fileURLToPath(
        new URL("../../packages/core/src/state/model-connection.ts", import.meta.url),
      ),
      "@prismshadow/penguin-core": fileURLToPath(
        new URL("../../packages/core/src", import.meta.url),
      ),
      "@prismshadow/penguin-hmr": fileURLToPath(new URL("../../packages/hmr/src", import.meta.url)),
      "@prismshadow/penguin-library-agent": fileURLToPath(new URL("../agent/src", import.meta.url)),
      "@prismshadow/penguin-library-agent-api": fileURLToPath(
        new URL("../agent-api/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-auth": fileURLToPath(new URL("../auth/src", import.meta.url)),
      "@prismshadow/penguin-library-db": fileURLToPath(new URL("../db/src", import.meta.url)),
      "@prismshadow/penguin-library-http": fileURLToPath(new URL("../http/src", import.meta.url)),
      "@prismshadow/penguin-library-machine": fileURLToPath(
        new URL("../machine/src", import.meta.url),
      ),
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
      "@prismshadow/penguin-library-terminal": fileURLToPath(
        new URL("../terminal/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-trace": fileURLToPath(new URL("../trace/src", import.meta.url)),
      "@prismshadow/penguin-library-workbench": fileURLToPath(
        new URL("../workbench/src", import.meta.url),
      ),
      "@prismshadow/penguin-library-workspace": fileURLToPath(
        new URL("../workspace/src", import.meta.url),
      ),
    },
    dedupe: ["@prismshadow/penguin-core"],
  },
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
  },
});
