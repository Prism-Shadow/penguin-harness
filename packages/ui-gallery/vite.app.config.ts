/**
 * The framed app's document on its own, for another site to frame: the real Web App against the
 * in-browser demo API (src/app), with the same plugins and options as the gallery's own build
 * (vite.app.ts), and nothing of the gallery's pages. The kit site's Gallery builds it into its
 * `app/` folder and serves it from its dev server (packages/kit-site/scripts/build-app.mjs and the
 * `galleryApp()` plugin in its vite.config.ts), passing `base` and the output folder inline.
 *
 * The document is written as `index.html`, so a static host serves it at the folder's address
 * (`<base>?route=…`) with no rewrite. The URL contract is the gallery's (src/app/frame.ts).
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { appDocumentConfig, appDocumentPlugins } from "./vite.app";

const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

/** Emits `app.html` as `index.html`. */
function documentAsIndex(): Plugin {
  return {
    name: "penguin:app-document-as-index",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      const doc = bundle["app.html"];
      if (doc?.type !== "asset") throw new Error("documentAsIndex: no app.html in the bundle");
      doc.fileName = "index.html";
    },
  };
}

export default defineConfig({
  ...appDocumentConfig,
  root: at("."),
  // The gallery's public folder holds only its favicon, which the document links.
  plugins: [...appDocumentPlugins(), documentAsIndex()],
  build: {
    ...appDocumentConfig.build,
    rollupOptions: { input: { app: at("./app.html") } },
  },
});
