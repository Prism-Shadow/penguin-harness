/**
 * The workspace's own types, read from its sources.
 *
 * A package's `exports` name the declarations its build writes (`dist/index.d.ts`), so a program
 * that reads another package's types needed that package built first, and built with declarations,
 * which is by far the slowest part of a build. `readTypesFromSources(ts)` makes one TypeScript
 * instance see, at the path of every declaration file a workspace package's `dist/` would hold,
 * the source that file is written from: `dist/kernel/index.d.ts` reads as `src/kernel/index.ts`.
 * The path stays the declaration's, so a program still takes the file for a declaration, and an
 * interface table names what it finds there as before. Declarations that are on disk are not
 * looked at, so those an earlier build left cannot leak into a new one.
 *
 * Only this repository's build steps use it, through scripts/penguin-kit.mjs and
 * scripts/gen-ifaces.mjs: every package's interface table and every plugin's reference docs. A
 * plugin outside this repository compiles against core's published declarations, through core's
 * own `penguin-kit` bin, which does not come through here.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** Where pnpm-workspace.yaml keeps the packages. */
const PACKAGE_DIRS = ["packages", "library", "plugins"];
/**
 * Exported declarations whose source has another name: `dist/<key>.d.ts` is `src/<value>.ts`, by
 * package. Every other one is `src/<key>.ts` or `src/<key>/index.ts`; an export that is neither
 * fails here, by name, rather than read as `any` in some package's table.
 */
const RENAMED = {
  "@prismshadow/penguin-server": {
    "ticket-id": "organization/ticket-id",
    "cli-shim": "services/cli-shim",
  },
};
const DECLARATION = ".d.ts";

/** The declaration files a manifest's `exports` name under `dist/`, less `dist/` and `.d.ts`. */
function exportedDeclarations(exports) {
  if (typeof exports === "string") {
    const rel = /^\.\/dist\/(.+)\.d\.ts$/.exec(exports)?.[1];
    return rel === undefined ? [] : [rel];
  }
  return exports !== null && typeof exports === "object"
    ? Object.values(exports).flatMap(exportedDeclarations)
    : [];
}

/**
 * The source the declaration `rel` is written from: `{ file }`, or `{ module }` when that source
 * is another module's, by its path under `src/` without the extension; null for none.
 */
function sourceOf(pkg, rel) {
  const renamed = RENAMED[pkg.name]?.[rel];
  if (renamed !== undefined) return sourceOf(pkg, renamed) && { module: renamed };
  const at = path.join(pkg.src, rel);
  const file = [`${at}.ts`, `${at}.tsx`].find((candidate) => fs.existsSync(candidate));
  if (file !== undefined) return { file };
  return fs.existsSync(path.join(at, "index.ts")) ? { module: `${rel}/index` } : null;
}

/** Every workspace package, by name: its directory, its `src/` and the declarations it exports. */
export function workspacePackages(root = ROOT) {
  const packages = new Map();
  for (const parent of PACKAGE_DIRS.filter((name) => fs.existsSync(path.join(root, name)))) {
    for (const name of fs.readdirSync(path.join(root, parent))) {
      const dir = path.join(root, parent, name);
      const manifest = path.join(dir, "package.json");
      if (!fs.existsSync(manifest)) continue;
      const { name: packageName, exports } = JSON.parse(fs.readFileSync(manifest, "utf8"));
      const types = exportedDeclarations(exports ?? null);
      const pkg = { name: packageName, dir, src: path.join(dir, "src"), types };
      for (const rel of types) {
        if (sourceOf(pkg, rel) === null) {
          throw new Error(
            `${packageName} exports dist/${rel}.d.ts, and neither src/${rel}.ts nor ` +
              `src/${rel}/index.ts is there: name its source in scripts/lib/workspace-types.mjs`,
          );
        }
      }
      packages.set(packageName, pkg);
    }
  }
  return packages;
}

const patched = new WeakSet();

/** Makes `ts`'s programs read the workspace's types from its sources (see the module doc). */
export function readTypesFromSources(ts, packages = workspacePackages()) {
  const { sys } = ts;
  if (patched.has(sys)) return;
  patched.add(sys);
  const byDir = new Map(
    [...packages.values()].map((pkg) => [pkg.dir.split(path.sep).join("/"), pkg]),
  );

  /**
   * `{ pkg, base, rel }` for a path under a workspace package's `dist/`, whether it is named by
   * the package's directory or through a `node_modules` link or pnpm's copy of it (`@file+…`; a
   * copy from the registry has its own declarations). `rel` is the path under `dist`.
   */
  const locate = (file) => {
    const at = file.replaceAll("\\", "/");
    const installed = at.lastIndexOf("/node_modules/");
    if (installed !== -1) {
      const m = /^((?:@[^/]+\/)?[^/]+)\/dist(?:\/(.*))?$/.exec(at.slice(installed + 14));
      const pkg = m === null ? undefined : packages.get(m[1]);
      if (pkg === undefined) return null;
      if (at.includes("/.pnpm/") && !at.slice(0, installed).includes("@file+")) return null;
      return { pkg, base: at.slice(0, installed + 14) + m[1], rel: m[2] ?? "" };
    }
    const dist = at.indexOf("/dist");
    const pkg = dist === -1 ? undefined : byDir.get(at.slice(0, dist));
    if (pkg === undefined || (at.length > dist + 5 && at[dist + 5] !== "/")) return null;
    return { pkg, base: at.slice(0, dist), rel: at.slice(dist + 6) };
  };
  /** The declaration at `file` when it is one of the workspace's, `source` null if there is none. */
  const declaration = (file) => {
    if (!file.endsWith(DECLARATION)) return null;
    const found = locate(file);
    if (found === null) return null;
    return { ...found, source: sourceOf(found.pkg, found.rel.slice(0, -DECLARATION.length)) };
  };

  const { fileExists, readFile, directoryExists, realpath } = sys;
  sys.fileExists = (file) => {
    const found = declaration(file);
    return found === null ? fileExists.call(sys, file) : found.source !== null;
  };
  sys.readFile = (file, encoding) => {
    const found = declaration(file);
    if (found === null) return readFile.call(sys, file, encoding);
    if (found.source === null) return undefined;
    if (found.source.module !== undefined) {
      // By import, so that the module's own relative imports are resolved from where it is.
      const from = path.posix.relative(path.posix.dirname(found.rel), found.source.module);
      return `export * from "./${from}.js";\n`;
    }
    // In a declaration file without an export list, every top-level name is exported.
    return `${readFile.call(sys, found.source.file, encoding)}\nexport {};\n`;
  };
  sys.directoryExists = (dir) => {
    const found = locate(dir);
    return found === null
      ? directoryExists.call(sys, dir)
      : fs.existsSync(path.join(found.pkg.src, found.rel));
  };
  sys.realpath = (file) => {
    const found = declaration(file);
    return found === null
      ? realpath.call(sys, file)
      : `${realpath.call(sys, found.base)}/dist/${found.rel}`;
  };
}
