/**
 * Plugin packages on disk, in the shape a built plugin has: a `package.json`, the
 * generated `ifaces.json` beside it (the module payload), and an entry whose default export
 * names the module classes. Plugin source is written the way a plugin author writes it
 * and lowered the way its build would lower it, so the fixture exercises the same
 * decorators the host reads.
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { stringify as stringifyToml } from "smol-toml";
import ts from "typescript";
import { usePushedPluginLibrary } from "@prismshadow/penguin-core";
import type { TestApp } from "./helpers.js";

/**
 * The decorators, as a plugin's bundle would carry them — here imported from this
 * checkout's built SDK by file URL, since a package under a temp dir resolves nothing.
 */
export const decorators = new URL("../../core/dist/plugin/index.js", import.meta.url).href;

/** Plugin source as a plugin author writes it, lowered the way its build would lower it. */
export function lower(source: string): string {
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}

export interface ClassPackage {
  name: string;
  /** The one module class the package exports (a `@Module()` with nothing to require or provide). */
  module: string;
  /** package.json `version`; default `1.0.0` (the plugin store keys an entry by name and version). */
  version?: string;
  /** package.json `main`; default `./index.js`. */
  main?: string;
  /** package.json `exports`, when the package declares them. */
  exports?: unknown;
  /** The entry's source, when it is not the default class (a package that throws on import, say). */
  index?: string;
}

/** Writes one plugin package into `dir` and returns its entry file. */
export async function writeClassPackage(dir: string, pkg: ClassPackage): Promise<string> {
  const main = pkg.main ?? "./index.js";
  const entry = path.join(dir, main);
  await mkdir(path.dirname(entry), { recursive: true });
  await writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: pkg.name,
      version: pkg.version ?? "1.0.0",
      type: "module",
      main,
      ...(pkg.exports !== undefined ? { exports: pkg.exports } : {}),
    }),
    "utf8",
  );
  await writeFile(
    path.join(dir, "ifaces.json"),
    JSON.stringify({
      ifaces: {},
      types: {},
      modules: {
        [pkg.module]: {
          name: pkg.module,
          requires: {},
          provides: {},
          contributes: {},
          children: [],
        },
      },
      plugin: { modules: [pkg.module], replaces: [] },
    }),
    "utf8",
  );
  await writeFile(
    entry,
    pkg.index ??
      lower(`import { Module } from ${JSON.stringify(decorators)};
             @Module() export class ${pkg.module} {}
             export default { modules: [${pkg.module}] };`),
    "utf8",
  );
  return entry;
}

/**
 * A stand-in for a package's npm integrity (`sha512-<base64>` of its tarball): what a fixture's
 * index row and store entry are keyed by. Distinct per name, version and optional `content`
 * tag, the way two packs of different content differ.
 */
export function integrityOf(name: string, version: string, content = ""): string {
  return `sha512-${createHash("sha512").update(`${name}@${version}#${content}`).digest("base64")}`;
}

/**
 * Rebuilds a shipped prefix's `index.json` the way scripts/build-plugins.mjs does: a row per
 * package the prefix's own package.json names, with the integrity its tarball would have
 * (`integrityOf`).
 */
export async function writeShippedIndex(prefix: string): Promise<void> {
  const manifest = JSON.parse(await readFile(path.join(prefix, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const index = [];
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    const stage = await mkdtemp(path.join(tmpdir(), "shipped-entry-"));
    try {
      const pkgDir = path.join(prefix, "node_modules", ...name.split("/"));
      const { version, main = "index.js" } = JSON.parse(
        await readFile(path.join(pkgDir, "package.json"), "utf8"),
      ) as { version: string; main?: string };
      // Different content packs to a different tarball, so it is tagged by its entry's code.
      const integrity = integrityOf(name, version, await readFile(path.join(pkgDir, main), "utf8"));
      index.push((await layOutEntry(stage, pkgDir, prefix, { stringifyToml, integrity })).manifest);
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  }
  await writeFile(path.join(prefix, "index.json"), JSON.stringify(sortIndex(index)));
}

/** What a package of content declares (core plugin/library.ts); each entry gets the id the shipped plugins use. */
export interface PluginContent {
  card?: Record<string, unknown>;
  /** Skill names, each at `skills/<name>`. */
  skills?: string[];
  /** The hook package: its `version` and commands, at `hooks/`. */
  hooks?: Record<string, unknown>;
  mcpServers?: Array<Record<string, unknown>>;
  workbenches?: string[];
}

/**
 * The `ifaces.json` gen-ifaces writes for a package whose one component declares `content` to
 * the plugin library's slots — what a content plugin's build leaves beside its package.json.
 */
export function contentTable(packageName: string, content: PluginContent): string {
  const plugin = packageName.slice(packageName.lastIndexOf("/") + 1);
  const contributes: Record<string, Array<Record<string, unknown>>> = {};
  if (content.card !== undefined)
    contributes["PluginLibraryModule.cards"] = [{ id: `${plugin}.card`, ...content.card }];
  if (content.skills !== undefined)
    contributes["PluginLibraryModule.skills"] = content.skills.map((name) => ({
      id: `${plugin}.skill.${name}`,
      name,
      path: `skills/${name}`,
    }));
  if (content.hooks !== undefined)
    contributes["PluginLibraryModule.hooks"] = [
      { id: `${plugin}.hooks`, path: "hooks", ...content.hooks },
    ];
  if (content.mcpServers !== undefined)
    contributes["PluginLibraryModule.mcpServers"] = content.mcpServers.map((server) => ({
      id: `${plugin}.mcp.${String(server.name)}`,
      ...server,
    }));
  if (content.workbenches !== undefined)
    contributes["PluginLibraryModule.workbenches"] = content.workbenches.map((name) => ({
      id: `${plugin}.workbench.${name}`,
      name,
      path: `workbenches/${name}`,
    }));
  const key = `${packageName}#Content`;
  return JSON.stringify({
    ifaces: { [key]: { name: "Content", methods: {}, slots: {} } },
    types: {},
    modules: {
      Content: {
        name: "Content",
        kind: "component",
        requires: {},
        provides: { Content: key },
        contributes,
        children: [],
      },
    },
    plugin: { modules: ["Content"], replaces: [] },
  });
}

/**
 * Writes `files` (paths relative to the package directory) as package `packageName` in the
 * data root's plugin prefix and lists it there, as an admin's install leaves it: the library
 * then carries it. Earlier packages written this way stay listed.
 */
export async function writePrefixPackage(
  root: string,
  packageName: string,
  files: Record<string, string>,
): Promise<string> {
  const prefix = path.join(root, "plugins");
  const dir = path.join(prefix, "node_modules", ...packageName.split("/"));
  for (const [rel, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await writeFile(path.join(dir, rel), body, "utf8");
  }
  const manifest = path.join(prefix, "package.json");
  const listed = await readFile(manifest, "utf8").then(
    (text) => JSON.parse(text) as { dependencies?: Record<string, string> },
    () => ({ dependencies: {} }),
  );
  await writeFile(
    manifest,
    JSON.stringify({
      name: "penguin-plugins",
      private: true,
      dependencies: { ...listed.dependencies, [packageName]: "*" },
    }),
    "utf8",
  );
  return dir;
}

/**
 * A hybrid plugin (PRFC-0031): a library plugin — its Skills, each at `skills/<name>` — that is
 * also a server module, the one class its entry exports and its table lists. A plugin's build
 * leaves this shape: the module class declares the Skills to the plugin library's slot, and
 * gen-ifaces writes them into the table beside the class.
 */
export interface HybridPackage {
  name: string;
  /** The module class. */
  module: string;
  skills: string[];
  /** The class stands in for a platform node (`plugin.replaces`) rather than adding one. */
  replaces?: boolean;
  /** The entry's source, when it is not the plain class (one whose setup throws, say). */
  index?: string;
  /** The card the class contributes too (`preinstall`, say); none when absent. */
  card?: Record<string, unknown>;
  /** What else the class contributes, by slot key (a system app it provides, say). */
  contributes?: Record<string, Array<Record<string, unknown>>>;
}

/** The files of a hybrid package, by path relative to its directory. */
export function hybridPackageFiles(pkg: HybridPackage): Record<string, string> {
  const plugin = pkg.name.slice(pkg.name.lastIndexOf("/") + 1);
  const files: Record<string, string> = {
    "package.json": JSON.stringify({
      name: pkg.name,
      version: "1.0.0",
      description: `The ${plugin} plugin.`,
      type: "module",
      main: "./index.js",
    }),
    "ifaces.json": JSON.stringify({
      ifaces: {},
      types: {},
      modules: {
        [pkg.module]: {
          name: pkg.module,
          requires: {},
          provides: {},
          contributes: {
            ...(pkg.card !== undefined
              ? { "PluginLibraryModule.cards": [{ id: `${plugin}.card`, ...pkg.card }] }
              : {}),
            "PluginLibraryModule.skills": pkg.skills.map((name) => ({
              id: `${plugin}.skill.${name}`,
              name,
              path: `skills/${name}`,
            })),
            ...pkg.contributes,
          },
          children: [],
        },
      },
      plugin:
        pkg.replaces === true
          ? { modules: [], replaces: [pkg.module] }
          : { modules: [pkg.module], replaces: [] },
    }),
    "index.js":
      pkg.index ??
      lower(`import { Module } from ${JSON.stringify(decorators)};
             @Module() export class ${pkg.module} {}
             export default { ${pkg.replaces === true ? "replaces" : "modules"}: [${pkg.module}] };`),
  };
  for (const name of pkg.skills) {
    files[`skills/${name}/SKILL.md`] =
      `---\nname: ${name}\ndescription: Do ${name}.\nversion: 2026.11.19.1\n---\n\n## Before you start\n`;
  }
  return files;
}

/** Writes a hybrid package into an npm prefix and names it in the prefix's manifest. */
async function intoPrefix(prefix: string, pkg: HybridPackage): Promise<void> {
  const manifest = path.join(prefix, "package.json");
  const listed = JSON.parse(
    await readFile(manifest, "utf8").catch(() => '{"name":"pushed","private":true}'),
  ) as { dependencies?: Record<string, string> };
  listed.dependencies = { ...listed.dependencies, [pkg.name]: "1.0.0" };
  await mkdir(prefix, { recursive: true });
  await writeFile(manifest, JSON.stringify(listed));
  const dir = path.join(prefix, "node_modules", ...pkg.name.split("/"));
  for (const [rel, body] of Object.entries(hybridPackageFiles(pkg))) {
    await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await writeFile(path.join(dir, rel), body);
  }
}

/**
 * What a hot push carried, as the runtime reports it (hmr.assetsDir()): the plugin library the
 * build was made with, and the plugin prefix it ships — what makes a package built in. Every
 * boot of the App reads both from there (hmr/platform.ts), a re-assembly's included. Shipping a
 * package again rewrites it in place, as the next build would carry it. The caller resets the
 * library with `usePushedPluginLibrary(null)` when it is done.
 */
export async function shipHybrids(t: TestApp, ...packages: HybridPackage[]): Promise<void> {
  const assets = path.join(t.root, "pushed-assets");
  for (const pkg of packages) {
    await intoPrefix(path.join(assets, "library"), pkg);
    await intoPrefix(path.join(assets, "plugins"), pkg);
  }
  (t.deps.hmr as { assetsDir(): string | null }).assetsDir = () => assets;
  usePushedPluginLibrary(path.join(assets, "library"));
}
