#!/usr/bin/env node
/**
 * Builds the kit for a Workbench page: dist/workbench/, which the Web App's build puts beside the
 * UI package's runtime (packages/ui/scripts/build-dist.mjs, which brings React). A page is served
 * without a bundler, so this is the kit for a browser:
 *
 *   manifest.json        { imports, parts, needs, icons, stylesheet, types, classes, hash }
 *   penguin-kit.js       the whole kit; lucide-react.js and recharts.js are the packages a kit page
 *                        draws its icons and charts with, sharing the kit's chunks, so there is one
 *                        copy
 *   kit-parts/           the same kit, apart: core.js with most of it, and a file for each component
 *                        that needs a large package of its own (Chart, DatePicker, Markdown). `parts`
 *                        says which file has a name, and the server points a page's import there
 *                        (library/workbench/src/page-imports.ts), so a page without a chart loads no
 *                        chart library. `icons` does the same for lucide: the page gets the drawings
 *                        it names, made by its file `make`, out of kit-classes/icons.json
 *   page-root.js         react-dom/client for these pages (src/workbench/page-root.tsx)
 *   penguin-kit.css      the kit's sheet (src/workbench/page.css); assets/ has KaTeX's and the
 *                        app icons
 *   kit-classes/         what the server compiles a page's own classes with: Tailwind's theme, the
 *                        kit's tokens and variants, and the classes penguin-kit.css has already
 *   kit-types/node_modules/  the kit's declarations in one file, and those they reach, the large
 *                        packages' rolled into a few files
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
import { fileURLToPath, pathToFileURL } from "node:url";
import { compile, Polyfills } from "@tailwindcss/node";
import { build as esbuild, transform } from "esbuild";
import { rollup } from "rollup";
import { dts } from "rollup-plugin-dts";
import {
  copyDeclarations,
  declarationClosure,
  reactFromImportMap,
} from "../../../scripts/page-runtime.mjs";
import { optimizeSurely } from "../../../scripts/tailwind-optimize.mjs";
import { dropDeadDeclarations, dropUnreadTailwindVariables } from "./dedupe-declarations.mjs";
import { leanTypes } from "./lean-types.mjs";
import { optimizeBlinkSelectors } from "./optimize-selectors.mjs";

const KIT = fileURLToPath(new URL("..", import.meta.url));
const OUT = path.join(KIT, "dist/workbench");
/** The declarations before they are copied: beside the kit's own node_modules, to resolve there. */
const TYPES = path.join(KIT, "dist/workbench-types");
const require = createRequire(path.join(KIT, "package.json"));
const ts = require("typescript");

const KIT_NAME = "@prismshadow/penguin-kit";
/** Packages that only some components need, and that are too much for a page without them. */
const LARGE =
  /node_modules[\\/](?:recharts|react-day-picker|motion|framer-motion|react-resizable-panels|embla-carousel-react|cmdk|input-otp|frimousse|uqr|react-markdown|@tanstack[\\/]react-virtual|@shadcn[\\/]react)[\\/]/;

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

/** Where the runtime's files lie, seen from a module of it: beside an entry, above the others. */
const RUNTIME =
  'new URL(/\\/kit-(chunks|parts)\\/[^/]*$/.test(import.meta.url) ? "../" : "./", import.meta.url)';

/** Gives a page's icon its component. */
const MAKE_ICON = "kit-parts/make-icon.js";

/** A page's import map names page-root.js for `react-dom/client`: there, React's goes by its file. */
const reactOfPageRoot = {
  name: "react-of-page-root",
  setup(build) {
    build.onResolve({ filter: /^react-dom\/client$/ }, (args) =>
      /page-root\.tsx$/.test(args.importer)
        ? { path: "./react-dom-client.js", external: true }
        : undefined,
    );
  },
};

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

/** Modules made here, by name: the entries of kit-parts/. */
const virtual = (modules) => ({
  name: "virtual",
  setup(build) {
    build.onResolve({ filter: /^virtual:/ }, (args) => ({
      path: args.path.slice("virtual:".length),
      namespace: "virtual",
    }));
    build.onLoad({ filter: /.*/, namespace: "virtual" }, (args) => ({
      contents: modules[args.path],
      loader: "ts",
      resolveDir: path.join(KIT, "src"),
    }));
  },
});

/** Every statement of the kit's index, by the part it goes to: `core`, or a component's own. */
async function partsOfTheKit() {
  const { metafile } = await esbuild({
    ...BROWSER,
    entryPoints: ["src/index.ts"],
    plugins: [reactFromImportMap, stylesheetAsLink, filesOfTheRuntime],
    metafile: true,
    write: false,
    splitting: true,
  });
  const needsLarge = (entry) => {
    const seen = new Set([entry]);
    for (const file of seen) {
      if (LARGE.test(file)) return true;
      for (const { path: next, kind } of metafile.inputs[file]?.imports ?? [])
        if (kind === "import-statement") seen.add(next);
    }
    return false;
  };
  const parts = { core: "" };
  const statements = read(path.join(KIT, "src/index.ts")).matchAll(/^export .* from "\.\/(.*)"$/gm);
  for (const [statement, from] of statements) {
    if (statement.startsWith("export type")) continue;
    const file = Object.keys(metafile.inputs).find((f) => f.replace(/\.tsx?$/, "") === `src/${from}`);
    if (file === undefined) throw new Error(`the kit's index names ${from}, which is not in it`);
    const part = needsLarge(file) ? path.basename(from) : "core";
    parts[part] = `${parts[part] ?? ""}${statement}\n`;
  }
  return parts;
}

/** The entries every page that draws with the kit loads. */
const EVERY_PAGE = ["page-root.js", "kit-parts/core.js", MAKE_ICON];

/**
 * Writes esbuild's modules with what every page loads in one file. Each set of entries that share a
 * module gets a chunk of its own from esbuild, so a page asked for fifty files, six at a time, and on
 * a busy computer that was most of its opening. Returns `needs` of the manifest: each module a
 * page's import map names, with the chunks it brings along.
 */
async function writeJoined({ outputFiles, metafile }) {
  const rel = (file) => path.relative(OUT, path.resolve(KIT, file)).split(path.sep).join("/");
  const code = new Map(outputFiles.map((file) => [rel(file.path), file.text]));
  const outputs = Object.entries(metafile.outputs).map(([file, output]) => [rel(file), output]);
  const imports = new Map(outputs.map(([file, output]) => [file, output.imports]));
  const every = new Set(EVERY_PAGE);
  for (const file of every) {
    for (const { path: next, kind, external } of imports.get(file))
      if (kind === "import-statement" && !external) every.add(rel(next));
  }
  const entries = outputs.filter(([, output]) => output.entryPoint !== undefined);
  const bundle = await rollup({
    input: Object.fromEntries(
      // A module loaded on demand has an entry point too, and stays a chunk.
      entries
        .filter(([file]) => !file.startsWith("kit-chunks/"))
        .map(([file]) => [file.replace(/\.js$/, ""), path.join(OUT, file)]),
    ),
    external: (id) => isBare(id) || /[\\/]react-dom-client\.js$/.test(id),
    plugins: [
      {
        name: "esbuild-outputs",
        resolveId: (id, importer) =>
          importer === undefined ? id : path.resolve(path.dirname(importer), id),
        load: (id) => code.get(rel(id)),
      },
    ],
    onwarn(warning, warn) {
      if (warning.code !== "CIRCULAR_DEPENDENCY") warn(warning);
    },
  });
  const { output } = await bundle.generate({
    format: "es",
    entryFileNames: "[name].js",
    chunkFileNames: "kit-chunks/[name]-[hash].js",
    manualChunks: (id) => (every.has(rel(id)) ? "every-page" : undefined),
  });
  await bundle.close();
  const chunks = new Map(output.map((chunk) => [chunk.fileName, chunk]));
  for (const [file, chunk] of chunks) {
    const { code: small } = await transform(chunk.code, { minify: true, target: BROWSER.target });
    mkdirSync(path.dirname(path.join(OUT, file)), { recursive: true });
    writeFileSync(path.join(OUT, file), small);
  }
  return Object.fromEntries(
    output
      .filter((chunk) => chunk.isEntry)
      .map(({ fileName }) => {
        const seen = new Set([fileName]);
        for (const file of seen)
          for (const next of chunks.get(file).imports) if (chunks.has(next)) seen.add(next);
        seen.delete(fileName);
        return [fileName, [...seen]];
      }),
  );
}

/** Builds the browser modules and returns `parts` of the manifest, exported name to file, and `needs`. */
async function buildModules() {
  const parts = await partsOfTheKit();
  const lucide = path.join(packageDir("lucide-react"), "dist/esm/createLucideIcon.mjs");
  const makeIcon = `export { default as createLucideIcon } from ${JSON.stringify(lucide)};`;
  const built = await esbuild({
    ...BROWSER,
    entryPoints: {
      "penguin-kit": "src/index.ts",
      "page-root": "src/workbench/page-root.tsx",
      recharts: "recharts",
      ...Object.fromEntries(
        Object.keys(parts).map((part) => [`kit-parts/${part}`, `virtual:${part}`]),
      ),
      [MAKE_ICON.replace(/\.js$/, "")]: "virtual:make-icon",
    },
    splitting: true,
    write: false,
    metafile: true,
    chunkNames: "kit-chunks/[name]-[hash]",
    plugins: [
      reactOfPageRoot,
      virtual({ ...parts, "make-icon": makeIcon }),
      reactFromImportMap,
      stylesheetAsLink,
      filesOfTheRuntime,
    ],
  });
  const names = {};
  for (const [file, { exports, entryPoint }] of Object.entries(built.metafile.outputs)) {
    const part = /kit-parts\/(.*)\.js$/.exec(file)?.[1];
    if (part === undefined || entryPoint === "virtual:make-icon") continue;
    for (const name of exports) names[name] ??= `kit-parts/${part}.js`;
  }
  // By itself: its `icons` names every icon, which would come along with each one the kit draws.
  await esbuild({
    ...BROWSER,
    entryPoints: { "lucide-react": "lucide-react" },
    plugins: [reactFromImportMap],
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
  return { parts: names, needs: await writeJoined(built) };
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

/** Lucide's icons: `drawings`, and under `names` each name a page may import one by. */
async function buildIcons() {
  const dir = path.join(packageDir("lucide-react"), "dist/esm");
  const load = (file) => import(pathToFileURL(path.join(dir, file)).href);
  const drawings = new Map();
  for (const file of readdirSync(path.join(dir, "icons")).filter((f) => f.endsWith(".mjs"))) {
    const { default: icon, __iconData } = await load(`icons/${file}`);
    if (__iconData !== undefined) drawings.set(icon, __iconData);
  }
  const names = {};
  for (const [name, icon] of Object.entries(await load("lucide-react.mjs"))) {
    if (drawings.has(icon)) names[name] = drawings.get(icon).name;
  }
  if (names.PlusIcon === undefined) throw new Error("lucide's icons are not where they were");
  writeFileSync(path.join(OUT, CLASSES, "icons.json"), JSON.stringify({
      names,
      drawings: Object.fromEntries([...drawings.values()].map((data) => [data.name, data])),
    }));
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

/**
 * The packages whose declarations are rolled into a few files each: hundreds of files otherwise,
 * which every app that draws with the kit would hold and the compiler read one by one.
 */
const ROLLED = /^(@base-ui\/react|recharts|react-day-picker|lucide-react)(?:\/(.*))?$/;

const TYPE_OPTIONS = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.ReactJSX,
  types: [],
  skipLibCheck: true,
};

async function rollTypes(input, options, dir) {
  const bundle = await rollup({
    input,
    onwarn(warning, warn) {
      // The second says that a type a page can't name is in use, which is so in the packages too.
      if (warning.code === "CIRCULAR_DEPENDENCY") return;
      if (/still references private shared type exports/.test(warning.message)) return;
      warn(warning);
    },
    ...options,
  });
  await bundle.write({ dir, format: "es", entryFileNames: "[name].d.ts", chunkFileNames: "chunk-[hash].d.ts" });
  await bundle.close();
}

/** Writes package `name` into `modules`: `subpaths` it is imported by, each a file of its own. */
async function rollPackage(name, subpaths, modules) {
  const host = ts.createCompilerHost(TYPE_OPTIONS);
  const from = path.join(KIT, "src/index.mts");
  const input = {};
  for (const subpath of subpaths) {
    const spec = subpath === "" ? name : `${name}/${subpath}`;
    const mode = ts.ModuleKind.ESNext;
    const found = ts.resolveModuleName(spec, from, TYPE_OPTIONS, host, undefined, undefined, mode);
    if (found.resolvedModule === undefined) throw new Error(`${spec} has no types`);
    input[subpath === "" ? "index" : subpath.replaceAll("/", "-")] =
      found.resolvedModule.resolvedFileName;
  }
  const dir = path.join(modules, name);
  await rollTypes(
    input,
    {
      external: (id) => /^(?:react|react-dom|clsx)(?:\/|$)/.test(id),
      plugins: [
        dts({
          respectExternal: true,
          compilerOptions: { ...TYPE_OPTIONS, preserveSymlinks: false },
        }),
      ],
    },
    dir,
  );
  const exports = Object.fromEntries(
    subpaths.map((subpath) => [
      subpath === "" ? "." : `./${subpath}`,
      { types: `./${subpath === "" ? "index" : subpath.replaceAll("/", "-")}.d.ts` },
    ]),
  );
  writeFileSync(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name, type: "module", exports }, null, 2)}\n`,
  );
  const licence = readdirSync(packageDir(name)).find((file) => /^licen[cs]e/i.test(file));
  if (licence !== undefined) cpSync(path.join(packageDir(name), licence), path.join(dir, licence));
}

/** Lucide's: each of its 5,000 names has a picture of itself in a comment. */
function shortenIconTypes(modules) {
  const file = path.join(modules, "lucide-react/index.d.ts");
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.ES2022, true);
  writeFileSync(file, ts.createPrinter({ removeComments: true }).printFile(source));
}

async function buildTypes() {
  await rollTypes(
    { index: path.join(KIT, "src/index.ts") },
    {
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
          compilerOptions: { preserveSymlinks: false, rootDir: KIT },
        }),
      ],
    },
    TYPES,
  );

  const modules = path.join(OUT, TYPES_DIR, "node_modules");
  const own = path.join(modules, KIT_NAME);
  mkdirSync(own, { recursive: true });
  const text = leanTypes(ts, read(path.join(TYPES, "index.d.ts")));
  writeFileSync(path.join(own, "index.d.ts"), text);
  const manifest = {
    name: KIT_NAME,
    type: "module",
    types: "./index.d.ts",
    exports: { ".": { types: "./index.d.ts" } },
  };
  writeFileSync(path.join(own, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  const specifiers = new Set([...text.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]));
  const rolled = new Map([
    ["lucide-react", [""]],
    ["recharts", [""]],
  ]);
  for (const specifier of specifiers) {
    const [, name, subpath = ""] = ROLLED.exec(specifier) ?? [];
    if (name === undefined || rolled.get(name)?.includes(subpath)) continue;
    rolled.set(name, [...(rolled.get(name) ?? []), subpath]);
  }
  // The small ones as they are, with what they reach.
  const entry = path.join(TYPES, "entry.d.ts");
  writeFileSync(
    entry,
    [...specifiers]
      .filter((specifier) => !ROLLED.test(specifier))
      .map((specifier) => `import ${JSON.stringify(specifier)};\n`)
      .join(""),
  );
  // React's declarations come with the UI package's half of the runtime.
  const react = ["@types/react", "@types/react-dom", "csstype"];
  copyDeclarations(
    declarationClosure(ts, entry, {}).filter(([name]) => !react.includes(name)),
    modules,
  );
  await Promise.all([...rolled].map(([name, subpaths]) => rollPackage(name, subpaths, modules)));
  shortenIconTypes(modules);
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
const [{ parts, needs }] = await Promise.all([buildModules(), buildStylesheet(), buildTypes()]);
buildClassSources();
await buildIcons();
writeFileSync(
  path.join(OUT, "manifest.json"),
  `${JSON.stringify(
    {
      imports: IMPORTS,
      parts,
      needs,
      icons: MAKE_ICON,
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
