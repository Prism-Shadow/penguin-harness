/** How the extension's pages are bundled: by the build for Chrome, and by the unit tests. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { KIT } from "../../outer-pages/scripts/kit.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The pages' scripts, in memory. */
export function bundlePages(options) {
  return build({
    absWorkingDir: root,
    entryPoints: {
      "pages/pair": "pages/pair.tsx",
      "pages/popup": "pages/popup.tsx",
      "pages/consent": "pages/consent.tsx",
    },
    bundle: true,
    target: "chrome116",
    jsx: "automatic",
    alias: KIT,
    define: { "process.env.NODE_ENV": '"production"' },
    loader: { ".css": "empty" },
    legalComments: "none",
    logLevel: "warning",
    write: false,
    ...options,
  });
}
