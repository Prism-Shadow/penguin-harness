/**
 * What the two halves of a Workbench page's runtime are built with alike: the UI package's
 * (packages/ui/scripts/build-dist.mjs, which also brings React) and the component kit's
 * (packages/kit/scripts/build-workbench.mjs). Both leave React to the page's import map, and both
 * carry the declarations a page is checked against as a flat `node_modules`.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/** React's modules as a page's import map answers them. */
export const REACT_IMPORTS = {
  react: "react.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "react-dom": "react-dom.js",
  "react-dom/client": "react-dom-client.js",
};

/**
 * Leaves React to the page's import map. An ES import of React stays a bare import. A CommonJS
 * `require` of it (React DOM's own, or a dependency's) cannot: esbuild would turn it into a
 * `require` call a browser does not have, so it is answered by a module that re-exports the bare
 * import instead. React's other entry points are not in the runtime and fail the build by name.
 */
export const reactFromImportMap = {
  name: "react-from-import-map",
  setup(build) {
    build.onResolve({ filter: /^react(?:-dom)?(?:\/.*)?$/ }, (args) => {
      if (!Object.hasOwn(REACT_IMPORTS, args.path)) {
        return { errors: [{ text: `${args.path} is not one of the runtime's React modules` }] };
      }
      if (args.kind === "require-call") return { path: args.path, namespace: "react-require" };
      return { path: args.path, external: true };
    });
    build.onLoad({ filter: /.*/, namespace: "react-require" }, (args) => ({
      contents: `export * from ${JSON.stringify(args.path)};`,
      loader: "js",
    }));
  },
};

/** The nearest directory holding `file` whose package.json names a package. */
function packageRoot(file) {
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).name) return dir;
  }
  throw new Error(`${file} belongs to no package`);
}

/**
 * The packages the declarations of `entry` reach, resolved as a page's compile resolves them
 * (NodeNext, no ambient types), each with the declaration files TypeScript loads from it. A
 * component's props name react-markdown's and zustand's types, and those the unified packages',
 * so a page needs them too or those props check as `any`. A name reached in two versions is one
 * entry for each, the second one under the packages that import it (`<importer>/node_modules/`).
 * `seed` maps the packages copied whole to their directories, which the closure must agree with.
 */
export function declarationClosure(ts, entry, seed) {
  const program = ts.createProgram([entry], {
    noEmit: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  });
  const packages = new Map(Object.entries(seed).map(([name, dir]) => [name, { dir, files: null }]));
  const others = new Map();
  for (const source of program.getSourceFiles()) {
    if (resolve(source.fileName) === resolve(entry)) continue;
    if (program.isSourceFileDefaultLibrary(source)) continue;
    const dir = packageRoot(source.fileName);
    const { name } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (!packages.has(name)) packages.set(name, { dir, files: new Set() });
    let found = packages.get(name);
    if (resolve(found.dir) !== resolve(dir)) {
      if (found.files === null) throw new Error(`the package's types reach ${name} twice: ${dir}`);
      if (!others.has(dir)) others.set(dir, { name, dir, files: new Set() });
      found = others.get(dir);
    }
    found.files?.add(relative(dir, source.fileName));
  }
  const out = [...packages].filter(([, { files }]) => files !== null);
  for (const { name, dir, files } of others.values()) {
    // pnpm links what a package imports beside it.
    const importers = [...packages].filter(([own, at]) => {
      const link = join(at.dir, ...own.split("/").map(() => ".."), name);
      return own !== name && existsSync(link) && realpathSync(link) === resolve(dir);
    });
    if (importers.length === 0) throw new Error(`nothing here imports ${name} from ${dir}`);
    for (const [own] of importers) out.push([`${own}/node_modules/${name}`, { dir, files }]);
  }
  return out;
}

/** Copies what {@link declarationClosure} found into the `node_modules` directory `modules`. */
export function copyDeclarations(closure, modules) {
  for (const [name, { dir, files }] of closure) {
    const licences = readdirSync(dir).filter((file) => /^licen[cs]e/i.test(file));
    for (const file of ["package.json", ...licences, ...files]) {
      mkdirSync(dirname(join(modules, name, file)), { recursive: true });
      cpSync(join(dir, file), join(modules, name, file));
    }
  }
}
