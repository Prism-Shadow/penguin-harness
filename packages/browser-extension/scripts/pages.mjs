/** How the extension's pages are bundled: by the build for Chrome, and by the unit tests. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The pages' scripts, in memory. */
export function bundlePages(options) {
  return build({
    absWorkingDir: root,
    entryPoints: {
      "pages/pair": "pages/pair.ts",
      "pages/popup": "pages/popup.ts",
      "pages/consent": "pages/consent.ts",
    },
    bundle: true,
    target: "chrome116",
    legalComments: "none",
    logLevel: "warning",
    write: false,
    ...options,
  });
}
