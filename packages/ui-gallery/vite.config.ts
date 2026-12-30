/**
 * Vite config: the component gallery (React SPA + Tailwind CSS 4), plus the framed Web App as a
 * second page. A dev tool run locally with `pnpm dev:gallery`, it is also published on the public
 * site under `/gallery/` (scripts/build-site.mjs builds it with `BASE_PATH=<base>gallery/`).
 *
 * Three documents come out of one build: `index.html`, the gallery site; `app.html`, the real
 * Web App mounted against an in-browser mock of its API (src/app); and `lib.html`, one component
 * library board made of the app's real components (src/library). The app's own source is
 * imported from `packages/web/src`; its network layer is swapped for the mock by
 * `mockWebNetwork()` (src/app/mock/vite-plugin.ts), and the two inline boot scripts — the
 * storage seed that gives a frame its own preferences, then the app's own pre-paint script,
 * generated from the package so neither can drift — are prepended to both framed documents at
 * serve and build time. The app's highlighting worker needs ES-format workers, as in the app's config,
 * and React is deduplicated so the app and the gallery never load two copies.
 *
 * `@prismshadow/penguin-ui` resolves to the live `packages/ui/src` through the workspace link (what
 * keeps it a link rather than pnpm's injected copy: the note on `injectWorkspacePackages` in
 * pnpm-workspace.yaml);
 * `penguinUi()` emits the bundled fonts' licence texts beside a build. Port 7372 is fixed and
 * strict: screenshot runs and quoted feedback links name it. BASE_PATH lets a static build be
 * served under a subpath, and `pageShells()` copies the document to every page's address, so a
 * static host serves each page. The vitest config stays separate (vitest's embedded vite types
 * conflict with vite 7's).
 *
 * The package source and the app's live outside this Vite root, which the dev server's file
 * watcher does not cover by default; the plugin below watches both.
 */
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { minifySurely } from "../../scripts/tailwind-optimize.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RSI_WORKBENCH_SEEDS, rsiWorkbenchSeedsDir } from "./src/app/mock/rsi-workbench-seeds";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { STATIC_BOOT_SCRIPT } from "../ui/src/boot";
import { penguinUi } from "../ui/src/vite-plugin";
import { scopeKitSheet, themeInPictures } from "../web/src/kit-beside/scope";
import { dropNonWoff2FontSources, libraryWebAliases } from "../web/vite.config";
import { storageSeedScript } from "./src/app/frame";
import { workbenchAssets } from "./src/app/mock/workbench-assets";
import { mockWebNetwork } from "./src/app/mock/vite-plugin";
import { deepPagePaths } from "./src/lib/page-paths";

const at = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

function watchPackageSources(): Plugin {
  // The app's sources include the library domains' web halves (the alias table compiles them
  // in), so a new file there invalidates the sheets too.
  const libraries = path.resolve(at("../../"), "library");
  const libraryWebRoots = fs
    .readdirSync(libraries, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(libraries, entry.name, "src", "web"))
    .filter((web) => fs.existsSync(web));
  const roots = [at("../ui/src/"), at("../web/src/"), ...libraryWebRoots];
  const stylesheets = [
    at("./src/styles.css"),
    at("./src/app/app.css"),
    at("./src/library/library.css"),
    at("../web/src/kit-beside/sheet.css"),
  ];
  return {
    name: "penguin:gallery-watch-sources",
    configureServer(server) {
      for (const root of roots) server.watcher.add(root);
      // Tailwind rescans a stylesheet's sources only when that stylesheet is transformed again,
      // and a file added outside the Vite root does not trigger that — a new component would
      // render without its utility classes until a restart. Invalidate the sheets and reload.
      server.watcher.on("add", (file) => {
        if (!roots.some((root) => file.startsWith(root)) || !/\.(tsx?|css)$/.test(file)) return;
        for (const sheet of stylesheets) {
          for (const mod of server.moduleGraph.getModulesByFile(sheet) ?? []) {
            server.moduleGraph.invalidateModule(mod);
          }
        }
        server.ws.send({ type: "full-reload" });
      });
    },
  };
}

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

/**
 * A copy of the gallery's document at every page's address (`s/chat/index.html`, …). Every route
 * is a full page load, and a static host answers with files only: without these, a reload or a
 * quoted link would get the host's 404 page (on the public site, the landing page's).
 */
function pageShells(): Plugin {
  return {
    name: "penguin:gallery-page-shells",
    apply: "build",
    // After Vite's own HTML plugin, which emits the processed documents in this same hook.
    enforce: "post",
    generateBundle(_options, bundle) {
      const index = bundle["index.html"];
      if (index?.type !== "asset") throw new Error("pageShells: no index.html in the bundle");
      for (const path of deepPagePaths()) {
        const fileName = `${decodeURIComponent(path.slice(1))}/index.html`;
        this.emitFile({ type: "asset", fileName, source: index.source });
      }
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

export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  plugins: [
    mockWebNetwork(),
    workbenchAssets(),
    react(),
    // Minified behind Tailwind, as in the app's own build.
    tailwindcss({ optimize: false }),
    minifySurely(
      import.meta.url,
      /\/src\/(?:styles|app\/app|library\/library|kit-beside\/sheet)\.css$/,
    ),
    penguinUi(),
    katexWoff2Only(),
    frameDocument(),
    pageShells(),
    watchPackageSources(),
  ],
  css: { postcss: { plugins: [scopeKitSheet, themeInPictures] } },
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
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    rollupOptions: {
      input: { gallery: at("./index.html"), app: at("./app.html"), library: at("./lib.html") },
    },
  },
  worker: { format: "es" },
  // Fixed PenguinHarness dev port; the allocation table lives in core's internal/ports.ts.
  server: { port: 7372, strictPort: true },
  preview: { port: 7372, strictPort: true },
});
