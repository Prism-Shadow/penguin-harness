import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@prismshadow\/penguin-library-bootstrap\/transport$/,
        replacement: fileURLToPath(new URL("../bootstrap/src/transport/index.ts", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-bootstrap",
        replacement: fileURLToPath(new URL("../bootstrap/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-http",
        replacement: fileURLToPath(new URL("../http/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-model",
        replacement: fileURLToPath(new URL("../model/src", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
  },
});
