/**
 * What it takes to serve or build the framed app's document (`app.html`): the real Web App against
 * the in-browser demo API. Shared by the gallery's own config (vite.config.ts), which builds it
 * beside the gallery's pages, and by vite.app.config.ts, which builds the document alone for
 * another site to frame (the kit site's Gallery: packages/kit-site/scripts/build-app.mjs).
 *
 * The plugins come in the order the gallery's config always had them: the network swap first,
 * then the workbench assets, React, Tailwind, the UI package's fonts, KaTeX's woff2-only filter
 * and the two inline boot scripts every framed document opens with.
 */
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { minifySurely } from "../../scripts/tailwind-optimize.mjs";
import type { Plugin, PluginOption, UserConfig } from "vite";
import { STATIC_BOOT_SCRIPT } from "../ui/src/boot";
import { penguinUi } from "../ui/src/vite-plugin";
import { dropNonWoff2FontSources, libraryWebAliases } from "../web/vite.config";
import { storageSeedScript } from "./src/app/frame";
import { RSI_WORKBENCH_SEEDS, rsiWorkbenchSeedsDir } from "./src/app/mock/rsi-workbench-seeds";
import { workbenchAssets } from "./src/app/mock/workbench-assets";
import { mockWebNetwork } from "./src/app/mock/vite-plugin";

/**
 * The framed documents, which open with two inline scripts, in the order a frame needs them. The
 * pre-paint script is the static one: the gallery is a static site with no theme server, so its
 * frames never link an imported pack.
 */
const FRAME_DOCUMENTS = ["app.html", "lib.html"];

function frameDocument(): Plugin {
  const scripts = `${storageSeedScript()};${STATIC_BOOT_SCRIPT}`;
  return {
    name: "penguin:gallery-frame-document",
    transformIndexHtml: {
      order: "pre",
      handler(_html, ctx) {
        if (!FRAME_DOCUMENTS.some((name) => ctx.filename.endsWith(name))) return;
        return [{ tag: "script", children: scripts, injectTo: "head-prepend" }];
      },
    },
  };
}

/** KaTeX's woff and truetype fallbacks stay out of the bundle, as in the app's own build. */
function katexWoff2Only(): Plugin {
  return {
    name: "penguin:katex-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("/katex/dist/") || !id.includes(".css")) return null;
      const next = dropNonWoff2FontSources(code);
      return next === code ? null : { code: next, map: null };
    },
  };
}

/** The plugins a framed document needs, in order. */
export function appDocumentPlugins(): PluginOption[] {
  return [
    mockWebNetwork(),
    workbenchAssets(),
    react(),
    tailwindcss({ optimize: false }),
    minifySurely(import.meta.url, /\/src\/app\/[\w-]+\.css$/),
    penguinUi(),
    katexWoff2Only(),
    frameDocument(),
  ];
}

/** The rest of a framed document's config: aliases, decorators, fonts and workers, as in the app's own. */
export const appDocumentConfig = {
  resolve: {
    alias: [
      ...libraryWebAliases,
      { find: RSI_WORKBENCH_SEEDS, replacement: rsiWorkbenchSeedsDir() },
    ],
    dedupe: ["react", "react-dom", "@prismshadow/penguin-ui", "@prismshadow/penguin-web-plugin"],
  },
  // The app's module classes use standard decorators; the dev server must lower them, as in
  // the app's own config.
  esbuild: { target: "es2022", jsx: "automatic" },
  build: {
    // Never inline a font, as in the web app: a small slice would otherwise sit in the
    // stylesheet as a data: URI, whatever theme is shown.
    assetsInlineLimit: (file: string) => (file.endsWith(".woff2") ? false : undefined),
  },
  worker: { format: "es" },
} satisfies UserConfig;
