import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

// The workspace imports the TypeScript source (package.json `exports`) and the server's build
// inlines it, and the package is private, so no consumer loads this build. Running it refreshes
// the server's injected copy of the source (pnpm's syncInjectedDepsAfterScripts), which is why
// the dev prestep runs it.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  ...declarations(),
  sourcemap: true,
});
