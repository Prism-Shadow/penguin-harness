#!/usr/bin/env node
/**
 * Builds the kit for a Workbench page: dist/workbench/, which the Web App's build puts beside the
 * UI package's runtime (packages/ui/scripts/build-dist.mjs, which brings React). A page is served
 * without a bundler, so this is the kit for a browser:
 *
 *   manifest.json        { imports, stylesheet, types, classes, hash }
 *   penguin-kit.js       the kit; lucide-react.js and recharts.js are the packages a kit page draws
 *                        its icons and charts with, sharing the kit's chunks, so there is one copy
 *   page-root.js         react-dom/client for these pages (src/workbench/page-root.tsx)
 *   penguin-kit.css      the kit's sheet (src/workbench/page.css); assets/ has KaTeX's and the
 *                        app icons
 *   kit-classes/         what the server compiles a page's own classes with: Tailwind's theme, the
 *                        kit's tokens and variants, and the classes penguin-kit.css has already
 *   kit-types/node_modules/  the kit's declarations in one file, and those they reach
 *
 * React is never in it: every import of it goes to the page's import map.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile, Polyfills } from "@tailwindcss/node";
import { build as esbuild } from "esbuild";
import { rollup } from "rollup";
import { dts } from "rollup-plugin-dts";
import {
  copyDeclarations,
  declarationClosure,
  reactFromImportMap,
} from "../../../scripts/page-runtime.mjs";
import { optimizeSurely } from "../../../scripts/tailwind-optimize.mjs";
import { dropDeadDeclarations, dropUnreadTailwindVariables } from "./dedupe-declarations.mjs";
import { optimizeBlinkSelectors } from "./optimize-selectors.mjs";

const KIT = fileURLToPath(new URL("..", import.meta.url));
const OUT = path.join(KIT, "dist/workbench");
/** The declarations before they are copied: beside the kit's own node_modules, to resolve there. */
const TYPES = path.join(KIT, "dist/workbench-types");
const require = createRequire(path.join(KIT, "package.json"));
const ts = require("typescript");

const KIT_NAME = "@prismshadow/penguin-kit";
const IMPORTS = {
  [KIT_NAME]: "penguin-kit.js",
  "lucide-react": "lucide-react.js",
  recharts: "recharts.js",
  "react-dom/client": "page-root.js",
};

/** Not served, so named apart from the UI package's files they lie among. */
const TYPES_DIR = "kit-types";
const CLASSES = "kit-classes";

const ICONS = "src/assets/app-icons";

const isBare = (spec) => !spec.startsWith(".") && !path.isAbsolute(spec) && !spec.startsWith("\0");
const read = (file) => readFileSync(file, "utf8");
const packageDir = (name) => {
  for (const root of require.resolve.paths(name)) {
    if (existsSync(path.join(root, name, "package.json"))) return path.join(root, name);
  }
  throw new Error(`${name} is not installed for the kit`);
};

/** The kit imports a style sheet at run time (KaTeX's): here that puts a link into the page. */
const stylesheetAsLink = {
  name: "stylesheet-as-link",
  setup(build) {
    build.onResolve({ filter: /\.css$/ }, (args) => ({
      path: path.basename(args.path),
      namespace: "stylesheet-link",
    }));
    build.onLoad({ filter: /.*/, namespace: "stylesheet-link" }, (args) => ({
      contents: `
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = new URL(${JSON.stringify(`assets/${args.path}`)}, ${RUNTIME}).href;
        await new Promise((done, fail) => {
          link.onload = done;
          link.onerror = () => fail(new Error("no style sheet at " + link.href));
          document.head.append(link);
        });`,
      loader: "js",
    }));
  },
};

/** Where the runtime's files lie, seen from a module of it: beside an entry, above a chunk. */
const RUNTIME = 'new URL(import.meta.url.includes("/kit-chunks/") ? "../" : "./", import.meta.url)';

/** The two places where the kit asks Vite for a file, answered with one of the runtime. */
const filesOfTheRuntime = {
  name: "files-of-the-runtime",
  setup(build) {
    const rewrite = (filter, from, to) =>
      build.onLoad({ filter }, (args) => {
        const code = read(args.path);
        const contents = code.replace(from, () => to);
        if (contents === code) throw new Error(`${args.path} no longer has ${from}`);
        return { contents, loader: "tsx" };
      });
    const icons = readdirSync(path.join(KIT, ICONS)).filter((file) => file.endsWith(".svg"));
    const drawings = icons.map((file) => {
      const url = `new URL(${JSON.stringify(`assets/app-icons/${encodeURIComponent(file)}`)}, ${RUNTIME})`;
      return `${JSON.stringify(`../assets/app-icons/${file}`)}: ${url}.href`;
    });
    rewrite(
      /[\\/]components[\\/]app-icon\.tsx$/,
      /\(import\.meta as [^)]*\)\.glob\([^)]*\)/,
      `({ ${drawings.join(", ")} })`,
    );
    rewrite(
      /[\\/]lib[\\/]highlighter\.tsx$/,
      'new URL("./highlight.worker.ts", import.meta.url)',
      `new URL("kit-highlight-worker.js", ${RUNTIME})`,
    );
  },
};

const BROWSER = {
  absWorkingDir: KIT,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  outdir: OUT,
  logLevel: "warning",
};

async function buildModules() {
  await esbuild({
    ...BROWSER,
    entryPoints: {
      "penguin-kit": "src/index.ts",
      "lucide-react": "lucide-react",
      recharts: "recharts",
    },
    splitting: true,
    chunkNames: "kit-chunks/[name]-[hash]",
    plugins: [reactFromImportMap, stylesheetAsLink, filesOfTheRuntime],
  });
  await esbuild({
    ...BROWSER,
    entryPoints: { "page-root": "src/workbench/page-root.tsx" },
    plugins: [
      {
        name: "page-imports",
        setup(build) {
          // The page's import map names this module for it, so React's own goes by its file.
          build.onResolve({ filter: /^react-dom\/client$/ }, () => ({
            path: "./react-dom-client.js",
            external: true,
          }));
          build.onResolve({ filter: /^(react|@prismshadow\/)/ }, (args) => ({
            path: args.path,
            external: true,
          }));
        },
      },
    ],
  });
  await esbuild({
    ...BROWSER,
    entryPoints: { "kit-highlight-worker": "src/lib/highlight.worker.ts" },
  });
  cpSync(path.join(KIT, ICONS), path.join(OUT, "assets/app-icons"), { recursive: true });
  const katex = path.join(packageDir("katex"), "dist");
  mkdirSync(path.join(OUT, "assets/fonts"), { recursive: true });
  writeFileSync(
    path.join(OUT, "assets/katex.min.css"),
    // Every browser this runs in reads woff2.
    read(path.join(katex, "katex.min.css")).replace(
      /\s*,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g,
      "",
    ),
  );
  for (const font of readdirSync(path.join(katex, "fonts"))) {
    if (font.endsWith(".woff2"))
      cpSync(path.join(katex, "fonts", font), path.join(OUT, "assets/fonts", font));
  }
}

async function buildStylesheet() {
  const file = path.join(KIT, "src/workbench/page.css");
  const compiler = await compile(read(file), {
    base: path.dirname(file),
    polyfills: Polyfills.None,
    onDependency() {},
  });
  const { code: minified } = await optimizeSurely(
    compiler.build([]),
    { file: "penguin-kit.css", minify: true },
    import.meta.url,
  );
  const { code } = dropUnreadTailwindVariables(
    dropDeadDeclarations(optimizeBlinkSelectors(minified).code).code,
  );
  writeFileSync(path.join(OUT, "penguin-kit.css"), code);
}

/** What the server compiles a page's own classes with (library/workbench/src/page-classes.ts). */
function buildClassSources() {
  const out = path.join(OUT, CLASSES);
  mkdirSync(out, { recursive: true });
  const styles = path.join(KIT, "src/styles");
  const animate = path.join(packageDir("tw-animate-css"), "dist/tw-animate.css");
  writeFileSync(
    path.join(out, "theme.css"),
    read(path.join(packageDir("tailwindcss"), "theme.css")),
  );
  writeFileSync(
    path.join(out, "kit.css"),
    [animate, path.join(styles, "base.css"), path.join(styles, "tokens.css")].map(read).join("\n"),
  );
  const candidates = [
    ...read(path.join(styles, "layout.css")).matchAll(/^@source inline\((["'])(.*)\1\);$/gm),
  ].map((match) => match[2]);
  if (candidates.length === 0) throw new Error("layout.css names no class");
  writeFileSync(path.join(out, "candidates.json"), JSON.stringify(candidates));
}

async function buildTypes() {
  const bundle = await rollup({
    input: path.join(KIT, "src/index.ts"),
    external: (id) => isBare(id) && !id.endsWith(".css"),
    plugins: [
      {
        name: "css-has-no-types",
        resolveId: (id) => (id.endsWith(".css") ? `\0css:${id}` : null),
        load: (id) => (id.startsWith("\0css:") ? "export {};" : null),
      },
      dts({
        tsconfig: path.join(KIT, "tsconfig.json"),
        respectExternal: true,
        compilerOptions: { preserveSymlinks: false },
      }),
    ],
    onwarn(warning, warn) {
      if (warning.code !== "CIRCULAR_DEPENDENCY") warn(warning);
    },
  });
  const file = path.join(TYPES, "index.d.ts");
  await bundle.write({ file, format: "es" });
  await bundle.close();

  const modules = path.join(OUT, TYPES_DIR, "node_modules");
  const own = path.join(modules, KIT_NAME);
  mkdirSync(own, { recursive: true });
  cpSync(file, path.join(own, "index.d.ts"));
  const manifest = {
    name: KIT_NAME,
    type: "module",
    types: "./index.d.ts",
    exports: { ".": { types: "./index.d.ts" } },
  };
  writeFileSync(path.join(own, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const entry = path.join(TYPES, "entry.d.ts");
  writeFileSync(
    entry,
    'export * from "./index.js";\nimport "lucide-react";\nimport "recharts";\n',
  );
  // React's declarations come with the UI package's half of the runtime.
  const react = ["@types/react", "@types/react-dom", "csstype"];
  const found = declarationClosure(ts, entry, {}).filter(
    ([name]) => name !== KIT_NAME && !react.includes(name),
  );
  copyDeclarations(found, modules);
  rmSync(TYPES, { recursive: true, force: true });
}

/** Stands for the files of `dirs`: the server compiles a page again when they change. */
function hashOf(dirs) {
  const hash = createHash("sha256");
  for (const dir of dirs) {
    for (const rel of readdirSync(path.join(OUT, dir), { recursive: true }).map(String).sort()) {
      const file = path.join(OUT, dir, rel);
      if (statSync(file).isFile()) hash.update(`\0${rel}\0`).update(readFileSync(file));
    }
  }
  return hash.digest("hex");
}

const started = Date.now();
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
await Promise.all([buildModules(), buildStylesheet(), buildTypes()]);
buildClassSources();
writeFileSync(
  path.join(OUT, "manifest.json"),
  `${JSON.stringify(
    {
      imports: IMPORTS,
      stylesheet: "penguin-kit.css",
      types: TYPES_DIR,
      classes: CLASSES,
      hash: hashOf([TYPES_DIR, CLASSES]),
    },
    null,
    2,
  )}\n`,
);
const files = readdirSync(OUT, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
console.log(
  `penguin-kit for Workbench pages: ${files.length} files in ${((Date.now() - started) / 1000).toFixed(1)}s`,
);
