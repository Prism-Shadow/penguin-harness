import { defineConfig } from "tsup";
import { buildGitDefine } from "../../../scripts/build-git-stamp.mjs";
import { ESM_CJS_BANNER } from "../../../scripts/esm-cjs-banner.mjs";

export default defineConfig([
  {
    entry: ["src/index.ts", "src/provider.ts", "src/bootstrap.ts", "src/pty-payload.ts"],
    format: ["esm"],
    target: "node24",
    platform: "node",
    dts: true,
    clean: ["!main.js*", "!preload.cjs*", "!launcher.js*"],
    sourcemap: true,
    external: ["electron"],
  },
  {
    entry: {
      main: "src/app-entry.ts",
      launcher: "../../bootloader/electron/src/launcher.ts",
    },
    format: ["esm"],
    target: "node24",
    platform: "node",
    clean: false,
    sourcemap: true,
    splitting: false,
    noExternal: [/^(?!electron$).+/],
    banner: { js: ESM_CJS_BANNER },
    external: ["electron"],
    define: buildGitDefine(),
  },
  {
    entry: { preload: "../../bootloader/electron/src/preload.ts" },
    format: ["cjs"],
    target: "node24",
    platform: "node",
    clean: false,
    sourcemap: true,
    splitting: false,
    noExternal: [/^(?!electron$).+/],
    external: ["electron"],
  },
]);
