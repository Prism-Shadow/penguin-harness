import { defineConfig } from "tsup";
import { buildGitDefine } from "../../scripts/build-git-stamp.mjs";
import { ESM_CJS_BANNER } from "../../scripts/esm-cjs-banner.mjs";

/**
 * Bundles the offline server and CLI payloads that `packages/desktop` ships on top of
 * `library/runtime/electron` (whose own build provides `main.js`, `preload.cjs`,
 * `launcher.js`, icons, tray, and staged `node-pty`).
 */
export default defineConfig([
  {
    entry: {
      server: "../server/dist/index.js",
      penguin: "../cli/dist/penguin.js",
    },
    format: ["esm"],
    target: "node24",
    platform: "node",
    clean: false,
    sourcemap: true,
    splitting: false,
    banner: { js: ESM_CJS_BANNER },
    external: ["electron"],
    define: buildGitDefine(),
  },
]);
