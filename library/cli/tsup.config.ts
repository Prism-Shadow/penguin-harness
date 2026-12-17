import { defineConfig } from "tsup";

const jsOnly = process.env.PENGUIN_BUILD_JS_ONLY === "1";

export default defineConfig({
  entry: [
    "src/client.ts",
    "src/connection.ts",
    "src/console-input.ts",
    "src/cut-text.ts",
    "src/i18n.ts",
    "src/index.ts",
    "src/messages.ts",
    "src/root-option.ts",
    "src/server-lock.ts",
    "src/stored-sign-in.ts",
    "src/table.ts",
    "src/zip-folder.ts",
  ],
  format: ["esm"],
  target: "node24",
  dts: !jsOnly,
  clean: jsOnly ? ["!**/*.d.ts"] : true,
  sourcemap: true,
});
