import { defineConfig } from "tsup";

// The package's dist entries. Every src file an import site reaches by subpath is an entry
// (the barrel and the session runtime); later slices of the server split land their files
// beside these and add their own.
export default defineConfig({
  entry: ["src/index.ts", "src/session-manager.ts"],
  format: ["esm"],
  target: "node24",
  dts: true,
  clean: true,
  sourcemap: true,
});
