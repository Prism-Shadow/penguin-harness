/**
 * Vite config: React SPA + Tailwind CSS 4.
 *
 * Dev server listens on 7365; `/api` and a machine's `/server/<machineId>/api` are proxied to the
 * **development** backend (127.0.0.1:7368 -- `pnpm dev:server`, deliberately not the installed
 * server's 7364, which is routinely running at the same time). Honors PORT so overriding the backend
 * port moves the proxy with it, and PENGUIN_API_PROXY overrides the whole target. SSE
 * (text/event-stream) passes through http-proxy transparently, no special config needed.
 * The vitest config is kept separate in vitest.config.ts (its embedded vite 5 types conflict with this
 * package's vite 7 plugin types, hence the separate file to avoid the clash).
 *
 * `penguinUi()` emits the licence texts of the shared UI package's bundled fonts beside the build
 * (`fonts-licenses/`) and copies the package's built Workbench runtime in as `workbench-runtime/`,
 * which the server serves to TSX Workbench pages: build `@prismshadow/penguin-ui` before this
 * package. It is imported by relative path on purpose — see its module doc.
 *
 * The dev server sends the server's page Content-Security-Policy (`WEB_APP_CSP`, imported by
 * relative path from the http vocabulary package's `page-csp.ts` — the file itself, not the
 * package's dist entry, so the config bundle inlines the source and no build is needed), which
 * the server serves from the same constant, so the two cannot drift.
 */
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { minifySurely } from "../../scripts/tailwind-optimize.mjs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { penguinThemes } from "../kit/src/themes/vite-plugin";
import {
  dropNonWoff2FontSources,
  FONT_LICENSES_DIR,
  penguinUi,
  THEME_PACKS_DIR,
} from "../ui/src/vite-plugin";
import { WEB_APP_CSP } from "../../library/http/src/page-csp";
import { penguinManifest } from "./scripts/penguin-manifest";
import { penguinSharedRuntime } from "./scripts/plugin-shared-runtime";
import { optimizeWebCss, verifyKitExtraCascade } from "./scripts/optimize-web-css.mjs";

/**
 * Resolves the `/api` proxy target: PENGUIN_API_PROXY replaces it outright, otherwise the
 * development backend on PORT — the same variable `pnpm dev:server` binds — defaulting to 7368.
 *
 * Empty counts as unset, as everywhere else PORT is read in this repo (server/src/config.ts,
 * cli/src/commands/serve.ts, scripts/run-with-env.mjs). Here `??` would be actively harmful: an
 * exported-but-empty `PORT=` yields `http://127.0.0.1:` — port 80 — and every /api call would be
 * answered by whatever happens to listen there, silently and without an error, which is the exact
 * wrong-backend failure this default exists to prevent.
 *
 * Takes the environment as an argument so the resolution can be unit-tested (a vite config's
 * `server.proxy` cannot be exercised without starting a dev server).
 */
export function apiProxyTarget(env: Record<string, string | undefined> = process.env): string {
  return env.PENGUIN_API_PROXY || `http://127.0.0.1:${env.PORT || "7368"}`;
}

/**
 * The calls the page addresses to one machine, `/server/<machineId>/api/…`
 * (src/lib/server-context.ts). The backend forwards them to that machine; the dev server only has
 * to hand them on. Without this entry Vite answered them itself: a GET came back as the SPA's
 * index.html with status 200 and anything else as an empty 404, so every request to a machine
 * failed with an unparseable answer under `pnpm dev` and nowhere else.
 *
 * A pattern rather than the `/server/` prefix, so that only API paths are taken from the SPA.
 */
export const MACHINE_API_PATH = "^/server/[^/]+/api(?:/|$)";

/**
 * The dev server's proxy table: the backend's own API, and its API for each machine. Takes the
 * environment as an argument for the same reason {@link apiProxyTarget} does.
 */
export function devProxy(env: Record<string, string | undefined> = process.env) {
  const target = apiProxyTarget(env);
  return {
    "/api": {
      target,
      changeOrigin: false,
      // The terminal stream (/api/terminals/:id/stream) is a WebSocket upgrade; without
      // this the proxy answers the handshake itself and the terminal never connects.
      ws: true,
    },
    "/assets/modules.json": { target, changeOrigin: false },
    "/assets/modules": { target, changeOrigin: false },
    [MACHINE_API_PATH]: { target, changeOrigin: false },
  };
}

// The gallery's config and this package's tests import it from here.
export { dropNonWoff2FontSources };

/**
 * Applies {@link dropNonWoff2FontSources} to KaTeX's stylesheet before Vite resolves the `url()`s
 * in it into emitted assets, which is what `enforce: "pre"` buys — by the time the `vite:css`
 * transform runs, the fallback URLs must already be gone or their files are copied regardless.
 */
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

/**
 * The old library's modules import their sheets themselves, and the app bundles those modules for
 * plugins built with the library, so the sheets would stand in every page. They are left out here:
 * src/older-plugins/older-plugins.css holds them, in the page only while such a plugin runs.
 */
function olderSheetsStayHere(): Plugin {
  const library = fileURLToPath(new URL("../ui/src/", import.meta.url));
  const left = "\0older-sheet";
  return {
    name: "penguin:older-sheets-stay-here",
    enforce: "pre",
    resolveId: (source, importer) =>
      /^\.{1,2}\/.*\.css$/.test(source) && importer?.startsWith(library) && /\.tsx?$/.test(importer)
        ? left
        : undefined,
    load: (id) => (id === left ? "export {};" : undefined),
  };
}

/**
 * The domain library packages' web halves, resolved to their TypeScript source: the packages sit
 * outside this one's dependency graph (their web halves are compiled by this app, not installed
 * into node_modules), so both bundlers resolve the faces — `@prismshadow/penguin-web/internal`,
 * its sibling `internal-hub`, and each package's `./web` entry and deep files — through this
 * table. TypeScript resolves the same specifiers through the matching `paths` in tsconfig.json;
 * keep the two in step.
 */
const LIBRARY_WEB_DOMAINS = [
  "auth",
  "agent",
  "machine",
  "messaging",
  "model",
  "observability",
  "organization",
  "plugin",
  "project",
  "sandbox",
  "session",
  "setting",
  "terminal",
  "trace",
  "workbench",
  "workspace",
] as const;

const LEGACY_WEB_FEATURES = ["semantic-id"] as const;

/**
 * The server's `model-catalog` subpath is a re-export of the model domain's catalog, so the two
 * names must land on one module: the library files read the catalog's source and the app's own
 * code reads the server subpath, and two copies of the provider table would disagree the moment
 * one of them is patched. Alias the subpath to the catalog's TypeScript source (the same file the
 * server's bundle inlines); the tsconfig `paths` mirror it.
 */
const serverModelCatalogAliases = [
  {
    find: /^@prismshadow\/penguin-server\/model-catalog$/,
    replacement: fileURLToPath(
      new URL("../../library/model/src/model-catalog/index.ts", import.meta.url),
    ),
  },
];

/**
 * The few values the pages take from a library's server half, from their sources: a library's build
 * is made for Node alone (tsup.library.ts puts `node:` imports at the head of every file). Nothing
 * that imports `node:` itself may stand here.
 */
const libraryFactAliases = [
  "auth/font-facts",
  "model/model-catalog/catalog",
  "setting/resource-limits",
].map((face) => {
  const [domain, ...rest] = face.split("/");
  return {
    find: new RegExp(`^@prismshadow/penguin-library-${face}$`),
    replacement: fileURLToPath(
      new URL(`../../library/${domain}/src/${rest.join("/")}.ts`, import.meta.url),
    ),
  };
});

/**
 * The component kit and the two icon sets the rewritten UI draws with (P4), resolved once, from
 * this package, for every file the app compiles: the library halves import them too, and they sit
 * outside this package's dependency graph. The kit is no dependency of this package at all: it
 * resolves to its TypeScript source (as the library faces do), so an edit to packages/kit reaches
 * the app at once, and declaring it would make pnpm hand this package (and the gallery, this
 * package) an injected copy instead of a link. Lucide and Kubai resolve to this package's own
 * install, so the app and every library half share one copy of each, and no library package
 * needs them in its own manifest. TypeScript resolves the same specifiers through the matching
 * `paths` in tsconfig.json (the kit's through its emitted declarations, scripts/gen-kit-types.mjs);
 * keep the two in step.
 */
const packageDir = (name: string): string =>
  path.dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));
const kitAliases = [
  {
    find: /^@prismshadow\/penguin-kit$/,
    replacement: fileURLToPath(new URL("../kit/src/index.ts", import.meta.url)),
  },
  // The themes' code stands outside the kit's index: what runs before the first paint, the packs'
  // names and manifests, and the credits (packages/kit/package.json, `exports`). So does KaTeX's
  // sheet, which only the app's Markdown grammar asks for.
  ...Object.entries({
    boot: "themes/boot.ts",
    themes: "themes/entry.ts",
    credits: "fonts/credits.ts",
    "formula-styles": "lib/formula-styles.ts",
  }).map(([name, file]) => ({
    find: new RegExp(`^@prismshadow/penguin-kit/${name}$`),
    replacement: fileURLToPath(new URL(`../kit/src/${file}`, import.meta.url)),
  })),
  {
    find: /^lucide-react$/,
    replacement: path.join(packageDir("lucide-react"), "dist/esm/lucide-react.mjs"),
  },
  {
    find: /^kubai-icons-react$/,
    replacement: path.join(packageDir("kubai-icons-react"), "dist/index.js"),
  },
  {
    find: /^kubai-icons-react\/line$/,
    replacement: path.join(packageDir("kubai-icons-react"), "dist/line/index.js"),
  },
  // Kubai's runtime through the app's shim: a hover-triggered icon listens on its control, never
  // on its own svg, which Chromium would make a Tab stop (src/lib/kubai-runtime.js).
  {
    find: /^kubai-icons\/runtime$/,
    replacement: fileURLToPath(new URL("./src/lib/kubai-runtime.js", import.meta.url)),
  },
  {
    find: /^kubai-icons-runtime-upstream$/,
    replacement: path.join(
      path.dirname(
        createRequire(path.join(packageDir("kubai-icons-react"), "package.json")).resolve(
          "kubai-icons/package.json",
        ),
      ),
      "dist/runtime.js",
    ),
  },
  // The kit's Chart is Recharts' own components plus the kit's parts, so a chart imports
  // Recharts beside the kit: the kit's copy, so both see one chart context.
  {
    find: /^recharts$/,
    replacement: path.join(
      path.dirname(
        createRequire(fileURLToPath(new URL("../kit/package.json", import.meta.url))).resolve(
          "recharts/package.json",
        ),
      ),
      "es6/index.js",
    ),
  },
];

/** The alias table above, as vite's `resolve.alias` entries (shared with vitest.config.ts). */
export const libraryWebAliases = [
  {
    find: /^@prismshadow\/penguin-web\/internal$/,
    replacement: fileURLToPath(new URL("./src/internal.ts", import.meta.url)),
  },
  {
    find: /^@prismshadow\/penguin-web\/internal-hub$/,
    replacement: fileURLToPath(new URL("./src/internal-hub.ts", import.meta.url)),
  },
  ...LIBRARY_WEB_DOMAINS.flatMap((domain) => [
    {
      find: new RegExp(`^@prismshadow/penguin-library-${domain}/web$`),
      replacement: fileURLToPath(
        new URL(`../../library/${domain}/src/web/index.ts`, import.meta.url),
      ),
    },
    {
      find: new RegExp(`^@prismshadow/penguin-library-${domain}/web/(.*)$`),
      replacement: fileURLToPath(new URL(`../../library/${domain}/src/web/$1`, import.meta.url)),
    },
  ]),
  ...LEGACY_WEB_FEATURES.map((feature) => ({
    find: new RegExp(`^@prismshadow/penguin-web/features/${feature}$`),
    replacement: fileURLToPath(new URL(`./src/features/${feature}/index.ts`, import.meta.url)),
  })),
  ...libraryFactAliases,
  ...serverModelCatalogAliases,
  ...kitAliases,
];

function isShikiDataChunk(moduleIds: readonly string[]): boolean {
  if (moduleIds.length === 0) return false;
  return moduleIds.every((id) =>
    /(?:@shikijs\/(?:langs|themes)|\/shiki\/dist\/(?:langs|themes))\//.test(id),
  );
}

function optimizeBlinkCss(): Plugin {
  return {
    name: "penguin:optimize-blink-css",
    enforce: "post",
    generateBundle(_options, bundle) {
      const jsChunks: string[] = [];
      const htmlTexts: string[] = [];

      for (const item of Object.values(bundle)) {
        if (item.type === "chunk" && typeof item.code === "string") {
          if (isShikiDataChunk(item.moduleIds)) continue;
          jsChunks.push(item.code);
        } else if (
          item.type === "asset" &&
          item.fileName.endsWith(".js") &&
          typeof item.source === "string"
        ) {
          jsChunks.push(item.source);
        } else if (
          item.type === "asset" &&
          item.fileName.endsWith(".html") &&
          typeof item.source === "string"
        ) {
          htmlTexts.push(item.source);
        }
      }

      let kitExtraHref: string | null = null;
      for (const item of Object.values(bundle)) {
        if (item.type !== "asset" || !item.fileName.endsWith(".css")) continue;
        if (typeof item.source !== "string") continue;
        const isIndex = item.fileName.includes("index-");
        const rawCss = item.source;
        const { code, kitExtraCss, stats } = optimizeWebCss(rawCss, "", {
          jsChunks,
          htmlTexts,
          emitKitExtra: isIndex,
        });
        item.source = code;
        if (isIndex) {
          if (kitExtraCss.length > 0) {
            const report = verifyKitExtraCascade(code, kitExtraCss, {
              jsChunks,
              htmlTexts,
              unprunedCss: rawCss,
            });
            const hash = createHash("sha256").update(kitExtraCss).digest("hex").slice(0, 8);
            const kitExtraFileName = `assets/kit-extra-${hash}.css`;
            this.emitFile({ type: "asset", fileName: kitExtraFileName, source: kitExtraCss });
            kitExtraHref = `/${kitExtraFileName}`;
            console.log(
              `[optimize-web-css] ${kitExtraFileName}: ${(stats.kitExtraBytes / 1024).toFixed(1)} KB` +
                ` (rules=${report.checkedExtraRules}, branches=${report.checkedExtraBranches}, kf=${stats.kitExtraKeyframes}, prop=${stats.kitExtraProperties}, layers=[${report.layers.join(",")}], cascade=OK)`,
            );
          }
          console.log(
            `[optimize-web-css] ${item.fileName}: ${(stats.originalBytes / 1024).toFixed(1)} KB -> ${(stats.finalBytes / 1024).toFixed(1)} KB` +
              ` (prunedRules=${stats.prunedRules}, prunedSel=${stats.prunedSelectors}, flatIs=${stats.flattenedIs}, debucket=${stats.debucketedUniversal}, coalescedAt=${stats.coalescedAtBlocks}, merged=${stats.mergedRules}+${stats.mergedBodies}, blinkRewritten=${stats.rewrittenBlinkRules})`,
          );
        }
      }

      if (kitExtraHref !== null) {
        const htmlAsset = Object.values(bundle).find(
          (item) =>
            item.type === "asset" &&
            item.fileName === "index.html" &&
            typeof item.source === "string",
        );
        if (!htmlAsset || htmlAsset.type !== "asset" || typeof htmlAsset.source !== "string") {
          throw new Error(
            "[optimize-web-css] Could not find index.html asset to record penguin-kit-extra-css metadata",
          );
        }
        const metaTag = `    <meta name="penguin-kit-extra-css" content="${kitExtraHref}" />\n  </head>`;
        if (htmlAsset.source.includes("  </head>")) {
          htmlAsset.source = htmlAsset.source.replace("  </head>", metaTag);
        } else if (htmlAsset.source.includes("</head>")) {
          htmlAsset.source = htmlAsset.source.replace("</head>", metaTag);
        } else {
          throw new Error("[optimize-web-css] index.html is missing </head>");
        }
      }
    },
  };
}

/**
 * The runtime of Agents' pages, the one thing the app's build still takes from the old library: its
 * themes and licences come from the kit (`penguinThemes`).
 */
function workbenchRuntime(): ReturnType<typeof penguinUi> {
  const plugin = penguinUi({ workbenchRuntime: true });
  return {
    ...plugin,
    generateBundle(options, bundle) {
      const emitFile: typeof this.emitFile = (file) =>
        [FONT_LICENSES_DIR, THEME_PACKS_DIR].some((dir) => file.fileName.startsWith(`${dir}/`))
          ? ""
          : this.emitFile(file);
      plugin.generateBundle.call({ emitFile }, options, bundle);
    },
  };
}

export default defineConfig({
  resolve: {
    alias: libraryWebAliases,
    // A shipped plugin's web half is compiled with the app (src/plugin-web.gen.ts): whichever
    // directory it resolves its imports from, the app and every plugin share one React, one UI
    // package (its toasts, tooltips and Esc layers) and one face holding the app's handed-over host.
    dedupe: ["react", "react-dom", "@prismshadow/penguin-ui", "@prismshadow/penguin-web-plugin"],
  },
  plugins: [
    penguinManifest(),
    penguinThemes(),
    workbenchRuntime(),
    penguinSharedRuntime(),
    react(),
    tailwindcss({ optimize: false }),
    minifySurely(import.meta.url, /\/(?:styles|older-utilities)\.css(?:\?transform-only)?$/),
    katexWoff2Only(),
    olderSheetsStayHere(),
    optimizeBlinkCss(),
  ],
  // The module classes (`module.ts`, web-root.ts) use standard decorators, which no browser
  // runs yet. The production build lowers them for its browser target; the dev server
  // transforms for `esnext` by default and would pass them through as a syntax error.
  esbuild: { target: "es2022", jsx: "automatic" },
  build: {
    // Never inline a font. Vite turns any asset under 4 KB into a data: URI, and a font slice the
    // stylesheet references would then ride inside the one render-blocking CSS file for every
    // session, whatever its theme. As its own file it is fetched only when some text needs it.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
    // Compressing some three thousand files only to print their sizes takes seconds of every build.
    reportCompressedSize: false,
  },
  // The highlighting worker loads its themes and each grammar with a dynamic import, so its
  // bundle has to be code-split — and Vite's default worker format, IIFE, cannot be. Without this
  // the build fails outright rather than shipping something subtly wrong, which is the good case.
  worker: { format: "es" },
  server: {
    // Fixed PenguinHarness dev port (stands alone — vite configs cannot import core TS,
    // so the numbers are literals here; the allocation table lives in core's internal/ports.ts).
    port: 7365,
    // Cross-origin requests to /api are the server's to answer, not Vite's: the Chrome extension
    // pairs from its own chrome-extension:// origin through this port, and Vite's default CORS
    // rule (localhost pages only) answered its preflight itself and refused it, so the request
    // never reached the server's pairing route. Off, the preflight is proxied like everything else.
    cors: false,
    // The server's page policy, so a violation shows during development, not first in a build.
    headers: { "Content-Security-Policy": WEB_APP_CSP },
    proxy: devProxy(),
  },
});
