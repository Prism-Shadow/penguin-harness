import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/index.ts",
    "src/main.ts",
    "src/preload.ts",
    "src/launcher.ts",
    "src/app-icon.ts",
    "src/app-identity.ts",
    "src/server-process.ts",
    "src/web-dist.ts",
    "src/builtin-browser.ts",
    "src/builtin-browser-rules.ts",
    "src/edit-menu.ts",
  ],
  format: ["esm"],
  target: "node24",
  platform: "node",
  dts: true,
  clean: true,
  sourcemap: true,
  external: ["electron"],
});
