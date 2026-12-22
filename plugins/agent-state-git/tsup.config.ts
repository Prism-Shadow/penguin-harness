import { defineConfig } from "tsup";
import { declarations } from "../../scripts/declarations.mjs";

// The runtime reads the fixed platform table and extracts the local package payload.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node24",
  ...declarations({ ships: true }),
  sourcemap: true,
});
