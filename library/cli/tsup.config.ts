import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";
import { namedEntries } from "../../scripts/named-entries.mjs";

export default defineConfig({
  entry: namedEntries([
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
  ]),
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
});
