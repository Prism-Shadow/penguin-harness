/**
 * The workspace packages under `library/`, `packages/` and `plugins/`: what each declares, what its
 * sources really import, and its height in that graph.
 */
import fs from "node:fs";
import path from "node:path";
import { walkTs } from "../../../references/src/extract/ast-utils";

export const WORKSPACE_ROOTS = ["library", "packages", "plugins"] as const;
export type WorkspaceRoot = (typeof WORKSPACE_ROOTS)[number];

export interface Workspace {
  root: WorkspaceRoot;
  /** The directory's own name: `agent` for `library/agent`. */
  short: string;
  /** Repository path: `library/agent`. */
  dir: string;
  name: string;
  version: string;
  description: string;
  private: boolean;
  /** Entry points a dependent may import. */
  entries: number;
  files: number;
  /** Lines of source with something on them, tests left out: the sum of `sources`. */
  lines: number;
  /** Repository path of each source file -> its lines. */
  sources: Map<string, number>;
  /** Outside packages declared for run time. */
  external: string[];
  /** Outside packages declared for development only. */
  externalDev: string[];
  /** Workspace packages its sources import, by package name. */
  imports: Map<string, ImportUse>;
  /** Workspace packages its manifest lists for run time. */
  declared: string[];
}

/** How many files import a package, by what the import brings in. */
export interface ImportUse {
  /** Code, outside the web half: what it needs to run. */
  code: number;
  /** Code, in the web half (`src/web/`), which the Web App compiles in as source. */
  web: number;
  /** Types only: gone once compiled. */
  types: number;
}

/**
 * Whether the import is a dependency between running code. A library's web half is left out: it is
 * compiled into the Web App, not loaded with the library.
 */
export function runsOn(item: Workspace, name: string): boolean {
  const use = item.imports.get(name);
  return use !== undefined && (use.code > 0 || (item.root !== "library" && use.web > 0));
}

const STATIC_IMPORT = /^(?:import|export)\s+(type\s+)?([^;"']*?)\s*from\s*["']([^"']+)["']/gm;
const BARE_IMPORT = /^import\s*["']([^"']+)["']/gm;
const DYNAMIC_IMPORT =
  /(?:await|=>|return|\(|=)\s*import\(\s*["']([^"']+)["']\s*\)(?!\s*\.\s*[A-Z])/g;

/** What one file imports: specifier -> whether it brings in code rather than types alone. */
export function importsOf(text: string): Map<string, boolean> {
  const found = new Map<string, boolean>();
  const add = (specifier: string, code: boolean) =>
    found.set(specifier, code || found.get(specifier) === true);
  for (const [, type, names = "", specifier = ""] of text.matchAll(STATIC_IMPORT)) {
    const list = /^\{([\s\S]*)\}$/.exec(names)?.[1];
    const types =
      list !== undefined &&
      list
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean)
        .every((name) => name.startsWith("type "));
    add(specifier, type === undefined && !types);
  }
  for (const pattern of [BARE_IMPORT, DYNAMIC_IMPORT])
    for (const [, specifier = ""] of text.matchAll(pattern)) add(specifier, true);
  return found;
}

interface Manifest {
  name?: string;
  version?: string;
  description?: string;
  private?: boolean;
  exports?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** The package an import names: `@scope/name/deep` and `name/deep` lose their subpath. */
function packageOf(specifier: string): string | null {
  if (/^(?:\.|\/|node:|virtual:|#)/.test(specifier)) return null;
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

export function readWorkspaces(repo: string): Workspace[] {
  const found = WORKSPACE_ROOTS.flatMap((root) => {
    const base = path.join(repo, root);
    if (!fs.existsSync(base)) return [];
    return fs
      .readdirSync(base)
      .filter((short) => fs.existsSync(path.join(base, short, "package.json")))
      .sort()
      .map((short) => {
        const file = path.join(base, short, "package.json");
        const manifest = JSON.parse(fs.readFileSync(file, "utf8")) as Manifest;
        return { root, short, dir: `${root}/${short}`, manifest };
      });
  });
  const names = new Set(found.map(({ manifest, dir }) => manifest.name ?? dir));

  return found.map(({ root, short, dir, manifest }) => {
    const name = manifest.name ?? dir;
    const files = walkTs(path.join(repo, dir, "src"));
    const sources = new Map<string, number>();
    const imports = new Map<string, ImportUse>();
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      sources.set(
        path.relative(repo, file).split(path.sep).join("/"),
        text.split("\n").filter((line) => line.trim() !== "").length,
      );
      const imported = new Map<string, boolean>();
      for (const [specifier, code] of importsOf(text)) {
        const target = packageOf(specifier);
        if (target !== null && target !== name && names.has(target))
          imported.set(target, code || imported.get(target) === true);
      }
      const web = path.relative(path.join(repo, dir), file).startsWith(path.join("src", "web"));
      for (const [target, code] of imported) {
        const use = imports.get(target) ?? { code: 0, web: 0, types: 0 };
        use[!code ? "types" : web ? "web" : "code"]++;
        imports.set(target, use);
      }
    }
    const runtime = Object.keys({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
      ...manifest.peerDependencies,
    });
    const outside = (list: string[]) => list.filter((item) => !names.has(item)).sort();
    const exported =
      manifest.exports !== null && typeof manifest.exports === "object"
        ? Object.keys(manifest.exports).filter((key) => key.startsWith("."))
        : ["."];
    return {
      root,
      short,
      dir,
      name,
      version: manifest.version ?? "",
      description: manifest.description ?? "",
      private: manifest.private === true,
      entries: exported.filter((key) => key !== "./package.json").length,
      files: files.length,
      lines: [...sources.values()].reduce((all, lines) => all + lines, 0),
      sources,
      external: outside(runtime),
      externalDev: outside(Object.keys(manifest.devDependencies ?? {})),
      imports,
      declared: runtime.filter((item) => names.has(item)).sort(),
    };
  });
}

/** A plugin that ships with the product and lives in another repository. */
export interface PinnedPlugin {
  short: string;
  /** `Prism-Shadow/penguin-harness-apps` */
  repository: string;
}

/** The server pins them by the address of a release archive. */
export function readPinnedPlugins(repo: string): PinnedPlugin[] {
  const file = path.join(repo, "packages/server/package.json");
  const { devDependencies = {} } = JSON.parse(fs.readFileSync(file, "utf8")) as Manifest;
  return Object.entries(devDependencies).flatMap(([name, from]) => {
    const repository = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\//.exec(from)?.[1];
    return name.startsWith("@penguinharness/") && repository !== undefined
      ? [{ short: name.slice("@penguinharness/".length), repository }]
      : [];
  });
}

/**
 * Each node's height in a dependency graph: 0 depends on nothing in it, and every other node sits
 * one above the highest it depends on. Nodes that depend on each other in a circle have no order
 * among themselves and share one height; `cycles` lists such circles.
 */
export function layersOf(graph: ReadonlyMap<string, readonly string[]>): {
  layers: Map<string, number>;
  cycles: string[][];
} {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const layers = new Map<string, number>();
  const cycles: string[][] = [];

  // Tarjan's algorithm: components come out with everything they depend on already placed.
  const visit = (node: string): void => {
    index.set(node, index.size);
    low.set(node, index.get(node)!);
    stack.push(node);
    const targets = (graph.get(node) ?? []).filter((to) => graph.has(to));
    for (const to of targets) {
      if (!index.has(to)) {
        visit(to);
        low.set(node, Math.min(low.get(node)!, low.get(to)!));
      } else if (stack.includes(to)) {
        low.set(node, Math.min(low.get(node)!, index.get(to)!));
      }
    }
    if (low.get(node) !== index.get(node)) return;
    const members = stack.splice(stack.indexOf(node));
    const below = members
      .flatMap((member) => graph.get(member) ?? [])
      .filter((to) => graph.has(to) && !members.includes(to))
      .map((to) => layers.get(to)!);
    const layer = below.length === 0 ? 0 : Math.max(...below) + 1;
    for (const member of members) layers.set(member, layer);
    if (members.length > 1) cycles.push([...members].sort());
  };
  for (const node of [...graph.keys()].sort()) if (!index.has(node)) visit(node);
  return { layers, cycles };
}
