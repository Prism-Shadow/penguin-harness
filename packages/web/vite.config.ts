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
import { readFileSync } from "node:fs";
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
  ...serverModelCatalogAliases,
  ...kitAliases,
];

function findEnclosingPackageJson(
  fileId: string,
  expectedName: string,
): { name: string; version: string } {
  const cleanId = fileId.split("?")[0]!;
  let dir = path.dirname(cleanId);
  for (let i = 0; i < 12; i++) {
    const candidate = path.join(dir, "package.json");
    try {
      const pkg = JSON.parse(readFileSync(candidate, "utf8")) as {
        name?: string;
        version?: string;
      };
      if (pkg.name === expectedName && typeof pkg.version === "string") {
        return { name: pkg.name, version: pkg.version };
      }
    } catch {
      // keep walking up
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `[penguin:patch-base-ui-perf] Could not locate package.json for ${expectedName} above ${cleanId}`,
  );
}

function assertPatchedPackageVersion(
  fileId: string,
  expectedName: string,
  expectedVersion: string,
): void {
  const pkg = findEnclosingPackageJson(fileId, expectedName);
  if (pkg.version !== expectedVersion) {
    throw new Error(
      `[penguin:patch-base-ui-perf] Expected ${expectedName}@${expectedVersion} for ${fileId}, found ${pkg.version}. Update or remove the patch in packages/web/vite.config.ts.`,
    );
  }
}

function replaceExact(code: string, needle: string, replacement: string, label: string): string {
  if (!code.includes(needle)) {
    throw new Error(
      `[penguin:patch-base-ui-perf] Patch needle missed for ${label}. Update or remove the patch in packages/web/vite.config.ts.`,
    );
  }
  return code.replace(needle, replacement);
}

export function patchBaseUiPerf(): Plugin {
  const verifiedVersions = new Set<string>();
  const ensureVersion = (id: string, pkgName: string, version: string) => {
    const key = `${pkgName}@${version}:${id}`;
    if (verifiedVersions.has(key)) return;
    assertPatchedPackageVersion(id, pkgName, version);
    verifiedVersions.add(key);
  };
  return {
    name: "penguin:patch-base-ui-perf",
    enforce: "pre",
    transform(code, id) {
      if (id.endsWith("/unist-util-visit-parents/lib/index.js")) {
        ensureVersion(id, "unist-util-visit-parents", "6.0.2");
        // Every Markdown block is walked by it, and each node's function is given a name of its own,
        // which only a stack trace shows. That was most of the walk: 15 µs a node, and 0.5 without.
        const next = replaceExact(
          code,
          `      Object.defineProperty(visit, 'name', {
        value:
          'node (' + color(node.type + (name ? '<' + name + '>' : '')) + ')'
      })
`,
          "",
          "unist-util-visit-parents",
        );
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/utils/InternalBackdrop.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const needle = `export const InternalBackdrop = /*#__PURE__*/React.forwardRef(function InternalBackdrop(props, ref) {`;
        if (!code.includes(needle) || !code.includes("cutout.getBoundingClientRect()")) {
          throw new Error(
            `[penguin:patch-base-ui-perf] Patch needle missed for InternalBackdrop.mjs (${id}).`,
          );
        }
        const next = `import * as React from 'react';
import { jsx as _jsx } from "react/jsx-runtime";
export const InternalBackdrop = /*#__PURE__*/React.forwardRef(function InternalBackdrop(props, ref) {
  const { cutout, ...otherProps } = props;
  const localRef = React.useRef(null);
  const mergedRef = React.useCallback((node) => {
    localRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  React.useEffect(() => {
    const el = localRef.current;
    if (!cutout || !el) {
      if (el) el.style.clipPath = '';
      return;
    }
    const raf = requestAnimationFrame(() => {
      if (!cutout.isConnected || !el.isConnected) return;
      const rect = cutout.getBoundingClientRect();
      el.style.clipPath = \`polygon(0% 0%,100% 0%,100% 100%,0% 100%,0% 0%,\${rect.left}px \${rect.top}px,\${rect.left}px \${rect.bottom}px,\${rect.right}px \${rect.bottom}px,\${rect.right}px \${rect.top}px,\${rect.left}px \${rect.top}px)\`;
    });
    return () => cancelAnimationFrame(raf);
  }, [cutout]);
  return /*#__PURE__*/_jsx("div", {
    ref: mergedRef,
    role: "presentation",
    "data-base-ui-inert": "",
    ...otherProps,
    style: {
      position: 'fixed',
      inset: 0,
      userSelect: 'none',
      WebkitUserSelect: 'none'
    }
  });
});
if (process.env.NODE_ENV !== "production") InternalBackdrop.displayName = "InternalBackdrop";
`;
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/toast/root/ToastRoot.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        // A toast that came was measured three times in its first frame, each with a pass over the
        // styles, a layout and a render of its own. It stands past the window's edge until then, so
        // one frame makes it, and the next one measures it, once, and starts its way in.
        const measured = replaceExact(
          code,
          `    lastToastIdRef.current = toast.id;
    recalculateHeight();
  }`,
          `    lastToastIdRef.current = toast.id;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => recalculateHeight(true));
    });
    return () => cancelAnimationFrame(frame);
  }`,
          "ToastRoot.mjs first measure",
        );
        // The front one, until it is measured, has no height set on it (style-penguin.css): there is
        // nothing to take away first. One behind already has the front one's, as two come at once.
        const standing = replaceExact(
          measured,
          `    const previousHeight = element.style.height;
    element.style.height = 'auto';
    const height = element.offsetHeight;
    element.style.height = previousHeight;`,
          `    const unset = toast.transitionStatus === 'starting' && toast.height === undefined && domIndex === 0;
    const previousHeight = element.style.height;
    if (!unset) element.style.height = 'auto';
    const height = element.offsetHeight;
    if (!unset) element.style.height = previousHeight;`,
          "ToastRoot.mjs height",
        );
        // Only the end of its way out is waited for; asking at its start laid the page out again.
        const next = replaceExact(
          standing,
          `  useOpenChangeComplete({
    open: toast.transitionStatus !== 'ending',`,
          `  useOpenChangeComplete({
    enabled: toast.transitionStatus === 'ending',
    open: toast.transitionStatus !== 'ending',`,
          "ToastRoot.mjs useOpenChangeComplete",
        );
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/toast/content/ToastContent.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const context = replaceExact(
          code,
          `    recalculateHeight
  } = useToastRootContext();`,
          `    recalculateHeight,
    toast
  } = useToastRootContext();`,
          "ToastContent.mjs context",
        );
        const once = replaceExact(
          context,
          `  useIsoLayoutEffect(() => {
    recalculateHeight();
    const node`,
          `  useIsoLayoutEffect(() => {
    // The toast it is in measures itself as it starts.
    const starts = toast.transitionStatus === 'starting';
    if (!starts) recalculateHeight();
    const node`,
          "ToastContent.mjs first measure",
        );
        const next = replaceExact(
          once,
          `new ResizeObserver(() => recalculateHeight(true));`,
          `new ResizeObserver(([{ contentRect: { width, height } }]) => {
      const was = size;
      size = { width, height };
      // Its first size is no change, and neither is the measured height, which is a whole number.
      if (was === null ? starts : was.width === width && Math.abs(was.height - height) < 1) return;
      recalculateHeight(true);
    });`,
          "ToastContent.mjs observer",
        );
        return {
          code: replaceExact(
            next,
            `    const resizeObserver =`,
            `    let size = null;
    const resizeObserver =`,
            "ToastContent.mjs size",
          ),
          map: null,
        };
      }
      if (id.includes("@base-ui/utils") && id.endsWith("/store/ReactStore.mjs")) {
        ensureVersion(id, "@base-ui/utils", "0.5.0");
        const needle = `  useContextCallback(key, fn) {
    React.useDebugValue(key);
    const stableFunction = useStableCallback(fn ?? NOOP);
    this.context[key] = stableFunction;
  }`;
        const next = replaceExact(
          code,
          needle,
          `  useContextCallback(key, fn) {
    React.useDebugValue(key);
    const stableFunction = useStableCallback(fn ?? NOOP);
    stableFunction.__hasFn = fn != null;
    this.context[key] = stableFunction;
  }`,
          "ReactStore.mjs useContextCallback",
        );
        return { code: next, map: null };
      }
      if (
        id.includes("@base-ui/react") &&
        (id.endsWith("/dialog/popup/DialogPopup.mjs") ||
          id.endsWith("/menu/popup/MenuPopup.mjs") ||
          id.endsWith("/popover/popup/PopoverPopup.mjs") ||
          id.endsWith("/select/popup/SelectPopup.mjs"))
      ) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const needle = `  useOpenChangeComplete({
    open,
    ref: store.context.popupRef,`;
        const next = replaceExact(
          code,
          needle,
          `  useOpenChangeComplete({
    enabled: open && Boolean(store.context.onOpenChangeComplete?.__hasFn),
    open,
    ref: store.context.popupRef,`,
          `${path.basename(id)} useOpenChangeComplete`,
        );
        return { code: next, map: null };
      }
      if (
        id.includes("@base-ui/react") &&
        id.endsWith("/floating-ui-react/components/FloatingFocusManager.mjs")
      ) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        // For modal popups, FloatingPortal renders no outside focus guards at all: publish the
        // modal flag synchronously via portalContext._setModal (without a setState re-render) so
        // FloatingPortal never attaches non-modal focusin/focusout tabbability toggling to modal
        // dialogs/menus. Non-modal popups keep Base UI's synchronous useIsoLayoutEffect
        // setFocusManagerState so outside guards and reopen enableFocusInside run on Frame 1.
        const next = replaceExact(
          code,
          `  useIsoLayoutEffect(() => {
    if (disabled || !portalContext) {
      return undefined;
    }
    portalContext.setFocusManagerState({
      modal,
      closeOnFocusOut,
      open,
      onOpenChange: store.setOpen,
      domReference
    });
    return () => {
      portalContext.setFocusManagerState(null);
    };
  }, [disabled, portalContext, modal, open, store, closeOnFocusOut, domReference]);`,
          `  useIsoLayoutEffect(() => {
    if (disabled || !portalContext) {
      return undefined;
    }
    if (modal) {
      portalContext._setModal?.(true);
      return () => {
        portalContext._setModal?.(false);
      };
    }
    portalContext._setModal?.(false);
    portalContext.setFocusManagerState({
      modal,
      closeOnFocusOut,
      open,
      onOpenChange: store.setOpen,
      domReference
    });
    return () => {
      portalContext.setFocusManagerState(null);
    };
  }, [disabled, portalContext, modal, open, store, closeOnFocusOut, domReference]);`,
          "FloatingFocusManager.mjs modal ref sync without setState",
        );
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/utils") && id.endsWith("/useScrollLock.mjs")) {
        ensureVersion(id, "@base-ui/utils", "0.5.0");
        const needle = `    // The page is already locked, either by the site author or by a non-Base UI overlay that`;
        const next = replaceExact(
          code,
          needle,
          `    // Skip mutating html/body overflow when the document viewport has no scroll overflow
    // (e.g. an h-full app shell whose panes scroll internally): avoids a full-document style
    // recalc on every overlay open/close while staying inactive in jsdom (clientHeight === 0).
    if (
      html.clientHeight > 0 &&
      html.scrollHeight <= html.clientHeight &&
      html.scrollWidth <= html.clientWidth &&
      body.scrollHeight <= body.clientHeight &&
      body.scrollWidth <= body.clientWidth
    ) {
      this.restore = () => {};
      return;
    }
    // The page is already locked, either by the site author or by a non-Base UI overlay that`,
          "useScrollLock.mjs non-scrollable viewport skip",
        );
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/floating-ui-react/hooks/useClick.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        let next = replaceExact(
          code,
          `  const frame = useAnimationFrame();
  const touchOpenTimeout = useTimeout();`,
          `  const frame = useAnimationFrame();
  const mousedownTimeout = useTimeout();
  const touchOpenTimeout = useTimeout();`,
          "useClick.mjs mousedownTimeout",
        );
        next = replaceExact(
          next,
          `        // Wait until focus is set on the element. This is an alternative to
        // \`event.preventDefault()\` to avoid :focus-visible from appearing when using a pointer.
        frame.request(() => {
          setOpenWithTouchDelay(nextOpen, nativeEvent, eventCurrentTarget, pointerType);
        });`,
          `        // Wait until the browser's default mousedown focus settles (same frame macrotask
        // instead of waiting an entire vsync via rAF) so :focus-visible stays suppressed on
        // mouse press without paying an extra frame before opening.
        mousedownTimeout.start(0, () => {
          setOpenWithTouchDelay(nextOpen, nativeEvent, eventCurrentTarget, pointerType);
        });`,
          "useClick.mjs mousedown macrotask",
        );
        next = replaceExact(
          next,
          `  }, [dataRef, eventOption, ignoreMouse, reason, store, stickIfOpen, toggle, frame, touchOpenTimeout, touchOpenDelay]);`,
          `  }, [dataRef, eventOption, ignoreMouse, reason, store, stickIfOpen, toggle, frame, mousedownTimeout, touchOpenTimeout, touchOpenDelay]);`,
          "useClick.mjs deps",
        );
        return { code: next, map: null };
      }
      if (
        id.includes("@base-ui/react") &&
        id.endsWith("/floating-ui-react/components/FloatingPortal.mjs")
      ) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        // Single-pass portal mount: instead of committing an empty <div data-base-ui-portal>
        // first, firing setPortalNode(div), and re-rendering to create a second portal for the
        // children, clone children directly into portalElement inside one createPortal call and
        // expose portalNode via a live getter on PortalContext (with a lazy subscriber fallback
        // only when a nested FloatingPortal mounts in the exact same commit as its parent).
        const needle = `export function useFloatingPortalNode(props = {}) {`;
        if (!code.includes(needle) || !code.includes("export const FloatingPortal =")) {
          throw new Error(
            `[penguin:patch-base-ui-perf] Patch needle missed for FloatingPortal.mjs (${id}).`,
          );
        }
        const next = `'use client';

import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { isNode } from '@floating-ui/utils/dom';
import { addEventListener } from '@base-ui/utils/addEventListener';
import { mergeCleanups } from '@base-ui/utils/mergeCleanups';
import { useId } from '@base-ui/utils/useId';
import { useIsoLayoutEffect } from '@base-ui/utils/useIsoLayoutEffect';
import { useStableCallback } from '@base-ui/utils/useStableCallback';
import { EMPTY_OBJECT } from '@base-ui/utils/empty';
import { FocusGuard } from "../../utils/FocusGuard.mjs";
import { enableFocusInside, disableFocusInside, getPreviousTabbable, getNextTabbable, isOutsideEvent } from "../utils/tabbable.mjs";
import { createChangeEventDetails } from "../../internals/createBaseUIEventDetails.mjs";
import { REASONS } from "../../internals/reasons.mjs";
import { createAttribute } from "../utils/createAttribute.mjs";
import { useRenderElement } from "../../internals/useRenderElement.mjs";
import { ownerVisuallyHidden } from "../../internals/constants.mjs";
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
const PortalContext = /*#__PURE__*/React.createContext(null);
if (process.env.NODE_ENV !== "production") PortalContext.displayName = "PortalContext";
export const usePortalContext = () => React.useContext(PortalContext);
const attr = createAttribute('portal');
export function useFloatingPortalNode(props = {}) {
  const {
    ref,
    container: containerProp,
    componentProps = EMPTY_OBJECT,
    elementProps,
    singlePass = false
  } = props;
  const uniqueId = useId();
  const portalContext = usePortalContext();
  const parentPortalNode = portalContext?.portalNode ?? null;
  const initialContainer =
    containerProp === null || typeof document === 'undefined'
      ? null
      : containerProp === undefined
        ? (portalContext ? parentPortalNode : document.body)
        : ((isNode(containerProp) ? containerProp : containerProp.current) ?? null);
  const [containerElement, setContainerElement] = React.useState(initialContainer);
  const portalNodeRef = React.useRef(null);
  const listenersRef = React.useRef(null);
  const subscribePortalNode = React.useCallback(fn => {
    if (!listenersRef.current) {
      listenersRef.current = new Set();
    }
    listenersRef.current.add(fn);
    return () => {
      listenersRef.current?.delete(fn);
    };
  }, []);
  const setPortalNodeRef = useStableCallback(node => {
    portalNodeRef.current = node;
    if (node !== null && listenersRef.current && listenersRef.current.size > 0) {
      for (const fn of listenersRef.current) {
        fn(node);
      }
    }
  });
  const containerRef = React.useRef(initialContainer);
  useIsoLayoutEffect(() => {
    if (containerProp === null) {
      if (containerRef.current) {
        containerRef.current = null;
        portalNodeRef.current = null;
        setContainerElement(null);
      }
      return undefined;
    }
    const sync = () => {
      const resolvedContainer =
        (containerProp && (isNode(containerProp) ? containerProp : containerProp.current)) ??
        portalContext?.portalNode ??
        (portalContext ? null : document.body);
      if (resolvedContainer == null) {
        if (containerRef.current) {
          containerRef.current = null;
          portalNodeRef.current = null;
          setContainerElement(null);
        }
        return;
      }
      if (containerRef.current !== resolvedContainer) {
        containerRef.current = resolvedContainer;
        portalNodeRef.current = null;
        setContainerElement(resolvedContainer);
      }
    };
    sync();
    if (
      containerProp === undefined &&
      portalContext &&
      !portalContext.portalNode &&
      typeof portalContext._subscribePortalNode === 'function'
    ) {
      return portalContext._subscribePortalNode(sync);
    }
    return undefined;
  }, [containerProp, portalContext, parentPortalNode]);
  const portalElement = useRenderElement('div', componentProps, {
    ref: [ref, setPortalNodeRef],
    props: [{
      id: uniqueId,
      [attr]: ''
    }, elementProps]
  });
  const portalSubtree =
    !singlePass && containerElement && portalElement
      ? /*#__PURE__*/ReactDOM.createPortal(portalElement, containerElement)
      : null;
  return {
    node: portalNodeRef.current,
    nodeRef: portalNodeRef,
    containerElement,
    element: portalElement,
    subscribePortalNode,
    nodeId: /*#__PURE__*/React.isValidElement(portalElement) ? portalElement.props.id : undefined,
    subtree: portalSubtree
  };
}
export const FloatingPortal = /*#__PURE__*/React.forwardRef(function FloatingPortal(componentProps, forwardedRef) {
  const {
    render,
    className,
    style,
    children,
    container,
    portalOwnerRole,
    ...elementProps
  } = componentProps;
  const {
    nodeRef: portalNodeRef,
    containerElement,
    element: portalElement,
    subscribePortalNode,
    nodeId: portalNodeId
  } = useFloatingPortalNode({
    container,
    ref: forwardedRef,
    componentProps,
    elementProps,
    singlePass: true
  });
  const beforeOutsideRef = React.useRef(null);
  const afterOutsideRef = React.useRef(null);
  const beforeInsideRef = React.useRef(null);
  const afterInsideRef = React.useRef(null);
  const [focusManagerState, setFocusManagerState] = React.useState(null);
  const focusInsideDisabledRef = React.useRef(false);
  const modalRef = React.useRef(false);
  const setModalFlag = React.useCallback((nextModal) => {
    modalRef.current = nextModal;
    if (nextModal && focusInsideDisabledRef.current && portalNodeRef.current) {
      enableFocusInside(portalNodeRef.current);
      focusInsideDisabledRef.current = false;
    }
  }, [portalNodeRef]);
  const modal = focusManagerState?.modal;
  const open = focusManagerState?.open;
  const shouldRenderGuards =
    !!focusManagerState && !focusManagerState.modal && focusManagerState.open && !!portalNodeRef.current;

  React.useEffect(() => {
    const portalNode = portalNodeRef.current;
    if (!portalNode || modal || modalRef.current) {
      return undefined;
    }
    function onFocus(event) {
      if (modalRef.current) {
        return;
      }
      const currentNode = portalNodeRef.current;
      if (currentNode && event.relatedTarget && isOutsideEvent(event)) {
        if (event.type === 'focusin') {
          if (focusInsideDisabledRef.current) {
            enableFocusInside(currentNode);
            focusInsideDisabledRef.current = false;
          }
        } else {
          disableFocusInside(currentNode);
          focusInsideDisabledRef.current = true;
        }
      }
    }
    return mergeCleanups(
      addEventListener(portalNode, 'focusin', onFocus, true),
      addEventListener(portalNode, 'focusout', onFocus, true)
    );
  }, [containerElement, modal, portalNodeRef]);
  useIsoLayoutEffect(() => {
    const portalNode = portalNodeRef.current;
    if (!portalNode || open !== true || !focusInsideDisabledRef.current) {
      return;
    }
    enableFocusInside(portalNode);
    focusInsideDisabledRef.current = false;
  }, [open, containerElement, portalNodeRef]);
  const portalContextValue = React.useMemo(() => ({
    beforeOutsideRef,
    afterOutsideRef,
    beforeInsideRef,
    afterInsideRef,
    get portalNode() {
      return portalNodeRef.current;
    },
    _subscribePortalNode: subscribePortalNode,
    _setModal: setModalFlag,
    setFocusManagerState
  }), [portalNodeRef, subscribePortalNode, setModalFlag]);
  const wrappedPortalElement =
    containerElement && portalElement
      ? /*#__PURE__*/ReactDOM.createPortal(
          /*#__PURE__*/React.isValidElement(portalElement)
            ? /*#__PURE__*/React.cloneElement(
                portalElement,
                undefined,
                /*#__PURE__*/_jsx(PortalContext.Provider, {
                  value: portalContextValue,
                  children
                })
              )
            : portalElement,
          containerElement
        )
      : null;
  return /*#__PURE__*/_jsxs(React.Fragment, {
    children: [
      shouldRenderGuards && /*#__PURE__*/_jsx(FocusGuard, {
        "data-type": "outside",
        ref: beforeOutsideRef,
        onFocus: event => {
          const portalNode = portalNodeRef.current;
          if (portalNode && isOutsideEvent(event, portalNode)) {
            beforeInsideRef.current?.focus();
          } else {
            const domReference = focusManagerState ? focusManagerState.domReference : null;
            const prevTabbable = getPreviousTabbable(domReference);
            prevTabbable?.focus();
          }
        }
      }),
      shouldRenderGuards && /*#__PURE__*/_jsx("span", {
        role: portalOwnerRole,
        "aria-owns": portalNodeId,
        style: ownerVisuallyHidden
      }),
      wrappedPortalElement,
      shouldRenderGuards && /*#__PURE__*/_jsx(FocusGuard, {
        "data-type": "outside",
        ref: afterOutsideRef,
        onFocus: event => {
          const portalNode = portalNodeRef.current;
          if (portalNode && isOutsideEvent(event, portalNode)) {
            afterInsideRef.current?.focus();
          } else {
            const domReference = focusManagerState ? focusManagerState.domReference : null;
            const nextTabbable = getNextTabbable(domReference);
            nextTabbable?.focus();
            if (focusManagerState?.closeOnFocusOut) {
              focusManagerState?.onOpenChange(false, createChangeEventDetails(REASONS.focusOut, event.nativeEvent));
            }
          }
        }
      })
    ]
  });
});
if (process.env.NODE_ENV !== "production") FloatingPortal.displayName = "FloatingPortal";
`;
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/utils/FloatingPortalLite.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const needle = `export const FloatingPortalLite = /*#__PURE__*/React.forwardRef(function FloatingPortalLite(componentProps, forwardedRef) {`;
        if (!code.includes(needle)) {
          throw new Error(
            `[penguin:patch-base-ui-perf] Patch needle missed for FloatingPortalLite.mjs (${id}).`,
          );
        }
        const next = `'use client';

import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { useFloatingPortalNode } from "../floating-ui-react/components/FloatingPortal.mjs";
export const FloatingPortalLite = /*#__PURE__*/React.forwardRef(function FloatingPortalLite(componentProps, forwardedRef) {
  const {
    children,
    container,
    className,
    render,
    style,
    ...elementProps
  } = componentProps;
  const {
    containerElement,
    element: portalElement
  } = useFloatingPortalNode({
    container,
    ref: forwardedRef,
    componentProps,
    elementProps,
    singlePass: true
  });
  if (!containerElement || !portalElement) {
    return null;
  }
  return /*#__PURE__*/ReactDOM.createPortal(
    /*#__PURE__*/React.isValidElement(portalElement)
      ? /*#__PURE__*/React.cloneElement(portalElement, undefined, children)
      : portalElement,
    containerElement
  );
});
if (process.env.NODE_ENV !== "production") FloatingPortalLite.displayName = "FloatingPortalLite";
`;
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/floating-ui-react/hooks/useFocus.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const needle = `return mergeCleanups(addEventListener(win, 'blur', onBlur),`;
        const helper = `const __sharedWinBlur = new WeakMap();
function __addSharedWinBlur(win, fn) {
  let entry = __sharedWinBlur.get(win);
  if (!entry) {
    const set = new Set();
    const dispatch = () => { for (const f of set) f(); };
    entry = { set, dispatch };
    __sharedWinBlur.set(win, entry);
  }
  if (entry.set.size === 0) win.addEventListener('blur', entry.dispatch);
  entry.set.add(fn);
  return () => {
    entry.set.delete(fn);
    if (entry.set.size === 0) win.removeEventListener('blur', entry.dispatch);
  };
}
`;
        let next = replaceExact(
          code,
          "const isMacSafari =",
          helper + "const isMacSafari =",
          "useFocus.mjs helper anchor",
        );
        next = replaceExact(
          next,
          needle,
          `return mergeCleanups(__addSharedWinBlur(win, onBlur),`,
          "useFocus.mjs blur listener",
        );
        return { code: next, map: null };
      }
      if (
        id.includes("@base-ui/react") &&
        id.endsWith("/collapsible/panel/useCollapsiblePanel.mjs")
      ) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const needle = `    const animationType = getAnimationType(panel, shouldPreventOpenAnimation);`;
        const next = replaceExact(
          code,
          needle,
          `    if ((!open && !mounted && transitionStatus !== 'ending') || (open && transitionStatus === 'idle')) {
      return undefined;
    }
    const animationType = getAnimationType(panel, shouldPreventOpenAnimation);`,
          "useCollapsiblePanel.mjs animationType",
        );
        return { code: next, map: null };
      }
      // A row on its way out of a list is lifted out of the flow. By a style sheet of its own, as
      // framer has it, the browser goes through the styles of the whole page once more in the frame
      // in which the rows move: here the row is given them itself, and its own ones back if it stays.
      if (id.includes("framer-motion") && id.endsWith("/AnimatePresence/PopChild.mjs")) {
        ensureVersion(id, "framer-motion", "15.0.2");
        let next = replaceExact(
          code,
          `        const style = doc.createElement("style");
        if (nonce)
            style.nonce = nonce;
        const parent = root ?? doc.head;
        parent.appendChild(style);`,
          `        const own = new Map();
        const style = { sheet: {
            insertRule(rule) {
                for (const part of rule.slice(rule.indexOf("{") + 1, -1).split(";")) {
                    const [name, value] = part.replace("!important", "").split(":");
                    if (!own.has(name))
                        own.set(name, [element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]);
                    element.style.setProperty(name, value, "important");
                }
            },
            deleteRule() { },
        } };`,
          "PopChild.mjs style sheet",
        );
        next = replaceExact(
          next,
          `            if (parent.contains(style)) {
                parent.removeChild(style);
            }`,
          `            style.sheet = null;
            for (const [name, [value, priority]] of own)
                element.style.setProperty(name, value, priority);`,
          "PopChild.mjs cleanup",
        );
        next = replaceExact(
          next,
          "        const doc = element.ownerDocument;\n",
          "",
          "PopChild.mjs document",
        );
        return { code: next, map: null };
      }
      if (id.includes("@base-ui/react") && id.endsWith("/tabs/indicator/TabsIndicator.mjs")) {
        ensureVersion(id, "@base-ui/react", "1.9.0");
        const startNeedle = `  const rerender = useForcedRerendering();`;
        const endNeedle = `  const activeTabPosition = isTabSelected ? {`;
        const startIdx = code.indexOf(startNeedle);
        const endIdx = code.indexOf(endNeedle);
        if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
          throw new Error(
            `[penguin:patch-base-ui-perf] Patch needle missed for TabsIndicator.mjs (${id}).`,
          );
        }
        const replacement = `  const [measured, setMeasured] = React.useState({
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    width: 0,
    height: 0,
    isTabSelected: false,
  });
  const measureRef = React.useRef(() => {});
  measureRef.current = () => {
    let left = 0;
    let right = 0;
    let top = 0;
    let bottom = 0;
    let width = 0;
    let height = 0;
    let isTabSelected = false;
    if (value != null && tabsListElement != null && tabsListElement.isConnected) {
      const activeTab = getTabElementBySelectedValue(value);
      if (activeTab != null && activeTab.isConnected) {
        isTabSelected = true;
        const { width: computedWidth, height: computedHeight } = getCssDimensions(activeTab);
        const { width: tabListWidth, height: tabListHeight } = getCssDimensions(tabsListElement);
        const tabRect = activeTab.getBoundingClientRect();
        const tabsListRect = tabsListElement.getBoundingClientRect();
        const scaleX = tabListWidth > 0 ? tabsListRect.width / tabListWidth : 1;
        const scaleY = tabListHeight > 0 ? tabsListRect.height / tabListHeight : 1;
        const layoutOffset = getLayoutOffset(activeTab, tabsListElement);
        left = layoutOffset.left;
        top = layoutOffset.top;
        const rectLeft = (tabRect.left - tabsListRect.left) / scaleX + tabsListElement.scrollLeft - tabsListElement.clientLeft;
        const rectTop = (tabRect.top - tabsListRect.top) / scaleY + tabsListElement.scrollTop - tabsListElement.clientTop;
        const tabTranslation = getActiveTabTranslation(activeTab);
        if (Math.abs(rectLeft - tabTranslation.x - left) <= MAX_LAYOUT_ROUNDING_ERROR && Math.abs(rectTop - tabTranslation.y - top) <= MAX_LAYOUT_ROUNDING_ERROR) {
          left = rectLeft;
          top = rectTop;
        }
        width = computedWidth;
        height = computedHeight;
        right = tabsListElement.scrollWidth - left - width;
        bottom = tabsListElement.scrollHeight - top - height;
      }
    }
    setMeasured((prev) =>
      prev.isTabSelected === isTabSelected &&
      prev.left === left &&
      prev.right === right &&
      prev.top === top &&
      prev.bottom === bottom &&
      prev.width === width &&
      prev.height === height
        ? prev
        : { left, right, top, bottom, width, height, isTabSelected },
    );
  };
  const rafRef = React.useRef(0);
  const scheduleMeasure = React.useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      measureRef.current();
    });
  }, []);
  const useIsoLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;
  // Measure synchronously before Frame 1 paints on mount, Activity reveal, and tab value changes;
  // rAF only for resize updates.
  useIsoLayoutEffect(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    measureRef.current();
  }, [value, tabsListElement]);
  React.useEffect(() => {
    const off = registerIndicatorUpdateListener(scheduleMeasure);
    return () => {
      off();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [registerIndicatorUpdateListener, scheduleMeasure]);
  const { left, right, top, bottom, width, height, isTabSelected } = measured;
`;
        return {
          code: code.slice(0, startIdx) + replacement + code.slice(endIdx),
          map: null,
        };
      }
      if (
        id.includes("framer-motion") &&
        id.endsWith("/motion/features/layout/MeasureLayout.mjs")
      ) {
        ensureVersion(id, "framer-motion", "15.0.2");
        const snapNeedle = `        if (drag ||
            prevProps.layoutDependency !== layoutDependency ||
            layoutDependency === undefined ||
            prevProps.isPresent !== isPresent) {
            projection.willUpdate();
        }
        else {
            this.safeToRemove();
        }`;
        const didNeedle = `        if (projection) {
            this.takeOver?.();
            projection.root.didUpdate();
            microtask.postRender(() => {`;
        let next = replaceExact(
          code,
          snapNeedle,
          `        if (drag ||
            prevProps.layoutDependency !== layoutDependency ||
            layoutDependency === undefined ||
            prevProps.isPresent !== isPresent) {
            this._willUpdate = true;
            projection.willUpdate();
        }
        else {
            this._willUpdate = prevProps.layoutId !== layoutId;
            this.safeToRemove();
        }`,
          "MeasureLayout.mjs getSnapshotBeforeUpdate",
        );
        next = replaceExact(
          next,
          didNeedle,
          `        if (projection) {
            this.takeOver?.();
            if (this._willUpdate) {
                this._willUpdate = false;
                projection.root.didUpdate();
            }
            if (!this.props.isPresent) microtask.postRender(() => {`,
          "MeasureLayout.mjs componentDidUpdate",
        );
        return { code: next, map: null };
      }
      if (id.includes("react-resizable-panels/dist/react-resizable-panels.js")) {
        ensureVersion(id, "react-resizable-panels", "4.27.4");
        const needle = `function Tt(e, t) {
  return Array.from(t).sort((n, o) => {
    const r = e === "horizontal" ? yc(n, o) : vc(n, o);
    return r !== 0 ? r : sr(n.element, o.element);
  });
}`;
        const next = replaceExact(
          code,
          needle,
          `function Tt(e, t) {
  const arr = Array.from(t);
  if (arr.length <= 1) return arr;
  const parent = arr[0].element?.parentElement;
  let useDomOrder = false;
  if (parent && typeof getComputedStyle === "function") {
    const ps = getComputedStyle(parent);
    const reversed = ps.flexDirection === "row-reverse" || ps.flexDirection === "column-reverse";
    const rtl = e === "horizontal" && ps.direction === "rtl";
    if (!reversed && !rtl) {
      let hasCustomOrder = false;
      for (let i = 0; i < arr.length; i++) {
        const ord = getComputedStyle(arr[i].element).order;
        if (ord !== "" && ord !== "0") {
          hasCustomOrder = true;
          break;
        }
      }
      if (!hasCustomOrder) useDomOrder = true;
    }
  }
  return arr.sort((n, o) => {
    if (useDomOrder) return sr(n.element, o.element);
    const r = e === "horizontal" ? yc(n, o) : vc(n, o);
    return r !== 0 ? r : sr(n.element, o.element);
  });
}`,
          "react-resizable-panels.js Tt sort",
        );
        return { code: next, map: null };
      }
      return null;
    },
  };
}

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
    patchBaseUiPerf(),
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
