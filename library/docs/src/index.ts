/**
 * Hot-updates `$PENGUIN_HOME/docs` to reflect the running build's English guides, base API
 * reference, active plugins, and custom Agent workbenches.
 *
 * Plugin docs are collected strictly via first-class contribution slots:
 * 1. `DocsModule.entries` — contributed by booted server-module plugins and delivered via kernel slots.
 * 2. `PluginLibraryModule.docs` — declared statically in `ifaces.json` and read via `PluginLibrary`.
 * External plugins without a docs contribution receive a minimal runtime overview page.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "@prismshadow/penguin-core";
import type { Contributed } from "@prismshadow/penguin-core/kernel";
import { pluginHostFrom } from "@prismshadow/penguin-library-plugin/host";
import type { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import { pluginSlugOf } from "@prismshadow/penguin-library-toolchain/docs-schema";
import type {
  BundleMeta,
  MdBaseIndex,
  MdGuidesNav,
  MdPluginIndex,
} from "@prismshadow/penguin-library-toolchain/docs-schema";
import {
  collectActivePlugins,
  collectRuntimeState,
  resolveContributedPluginDocs,
  resolveDocsBundleDir,
} from "./collect.js";
import {
  renderActiveStatusSection,
  renderDynamicIndexes,
  renderMinimalPluginOverview,
} from "./render.js";
import { DocsSync, isSafeRel } from "./types.js";
import type {
  ActivePluginRecord,
  DocsSyncPorts,
  DocsSyncResult,
  DocsSyncSlots,
  ManagedMarker,
} from "./types.js";

export {
  collectActivePlugins,
  DocsSync,
  pluginSlugOf,
  resolveContributedPluginDocs,
  resolveDocsBundleDir,
};
export type { ActivePluginRecord, DocsSyncPorts, DocsSyncResult, DocsSyncSlots };

const MANAGED_MARKER = ".penguin-docs-managed.json";
const syncChainsByRoot = new Map<string, Promise<unknown>>();

function serializeByDir<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(dir);
  const prev = syncChainsByRoot.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const settled = next
    .then(
      () => {},
      () => {},
    )
    .finally(() => {
      if (syncChainsByRoot.get(key) === settled) syncChainsByRoot.delete(key);
    });
  syncChainsByRoot.set(key, settled);
  return next;
}

function statDocsTree(docsDir: string): Array<[string, number, number]> | null {
  try {
    const out: Array<[string, number, number]> = [];
    for (const entry of fs.readdirSync(docsDir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue;
      const abs = path.join(entry.parentPath, entry.name);
      const st = fs.lstatSync(abs);
      if (!st.isFile() || st.isSymbolicLink()) continue;
      out.push([path.relative(docsDir, abs).split(path.sep).join("/"), st.size, st.mtimeMs]);
    }
    return out.sort((a, b) => a[0].localeCompare(b[0]));
  } catch {
    return null;
  }
}

function isSymlinkSync(target: string): boolean {
  try {
    return fs.lstatSync(target).isSymbolicLink();
  } catch {
    return false;
  }
}

function assertNoSymlinkUnder(rootDir: string, targetPath: string): void {
  const rel = path.relative(rootDir, targetPath);
  if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Refusing to write outside docs root (${rootDir}): ${targetPath}`);
  }
  let cur = rootDir;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    if (isSymlinkSync(cur)) {
      throw new Error(`Refusing to traverse symlink inside docs root: ${cur}`);
    }
  }
}

async function writeSafe(rootDir: string, rel: string, content: string | Buffer): Promise<void> {
  if (!isSafeRel(rel)) throw new Error(`Invalid relative docs path: ${rel}`);
  const full = path.join(rootDir, ...rel.split("/"));
  assertNoSymlinkUnder(rootDir, full);
  await fsp.mkdir(path.dirname(full), { recursive: true });
  assertNoSymlinkUnder(rootDir, full);
  await atomicWriteFile(full, content);
}

function readPreviousMarker(outDir: string): ManagedMarker | null {
  const p = path.join(outDir, MANAGED_MARKER);
  if (!fs.existsSync(p) || isSymlinkSync(p)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<ManagedMarker>;
    if (
      parsed.version === 1 &&
      typeof parsed.fingerprint === "string" &&
      typeof parsed.bundleHash === "string" &&
      Array.isArray(parsed.files) &&
      parsed.files.every((f) => typeof f === "string")
    ) {
      return parsed as ManagedMarker;
    }
  } catch {
    // ignore corrupt marker
  }
  return null;
}

function pruneEmptyDirs(rootDir: string, relFile: string): void {
  let dir = path.dirname(path.join(rootDir, ...relFile.split("/")));
  const canonicalRoot = path.resolve(rootDir);
  while (dir !== canonicalRoot && dir.startsWith(canonicalRoot + path.sep)) {
    if (isSymlinkSync(dir)) break;
    try {
      if (fs.readdirSync(dir).length > 0) break;
      fs.rmdirSync(dir);
    } catch {
      break;
    }
    dir = path.dirname(dir);
  }
}

/**
 * Synchronizes `<root>/docs` (`$PENGUIN_HOME/docs`) from the base `docs-bundle/` + the currently
 * active plugins' contributed `docs/` directories.
 *
 * Trust model: `$PENGUIN_HOME/docs` is a server-managed directory for its emitted paths
 * (`index.md`, `guides/`, `reference/`, `.penguin-docs-managed.json`). Unmanaged sibling files
 * outside those paths are left untouched; stale managed files recorded in the marker are pruned.
 * All writes to the same output directory are serialized across HMR generations.
 */
export function syncHomeDocs(options: {
  root: string;
  bundleDir?: string | null;
  assetsDir?: string | null;
  serverPkgDir?: string | null;
  host?: PluginHost | null;
  library?: Pick<PluginLibrary, "list"> | null;
  contributed?: readonly Contributed[];
  activePlugins?: ActivePluginRecord[];
}): Promise<DocsSyncResult> {
  const outDir = path.join(options.root, "docs");
  return serializeByDir(outDir, () => syncHomeDocsUnlocked(options, outDir));
}

async function syncHomeDocsUnlocked(
  options: {
    root: string;
    bundleDir?: string | null;
    assetsDir?: string | null;
    serverPkgDir?: string | null;
    host?: PluginHost | null;
    library?: Pick<PluginLibrary, "list"> | null;
    contributed?: readonly Contributed[];
    activePlugins?: ActivePluginRecord[];
  },
  outDir: string,
): Promise<DocsSyncResult> {
  const bundleDir =
    options.bundleDir ?? resolveDocsBundleDir(options.assetsDir, options.serverPkgDir);
  if (!bundleDir) {
    return {
      updated: false,
      skippedReason: "docs-bundle not found",
      outDir,
      fileCount: 0,
      activePlugins: [],
    };
  }
  if (isSymlinkSync(outDir)) {
    throw new Error(`Refusing to write into symlinked docs directory: ${outDir}`);
  }

  const meta = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "bundle-meta.json"), "utf8"),
  ) as BundleMeta;
  const state = await collectRuntimeState({
    root: options.root,
    host: options.host,
    library: options.library,
    contributed: options.contributed,
    skipPlugins: options.activePlugins !== undefined,
  });
  const active = options.activePlugins ?? state.activePlugins;
  const { customWorkbenches } = state;

  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        bundleHash: meta.hash,
        active: active.map((a) => ({
          p: a.packageName,
          v: a.version,
          d: a.docsDir ?? null,
          df: a.docsDir ? statDocsTree(a.docsDir) : null,
          m: a.serverModules,
          s: a.skills,
          h: a.hooks,
          w: a.workbenches,
          c: a.mcpServers,
          a: a.agents,
          t: a.loaded?.stamp ?? null,
        })),
        customWorkbenches,
      }),
    )
    .digest("hex")
    .slice(0, 24);

  const prev = readPreviousMarker(outDir);
  if (
    prev &&
    prev.fingerprint === fingerprint &&
    prev.files.length > 0 &&
    prev.files.every((rel) => {
      if (!isSafeRel(rel)) return false;
      const p = path.join(outDir, ...rel.split("/"));
      return fs.existsSync(p) && !isSymlinkSync(p);
    })
  ) {
    return {
      updated: false,
      outDir,
      fileCount: prev.files.length,
      activePlugins: active.map((a) => a.packageName),
    };
  }

  await fsp.mkdir(outDir, { recursive: true });
  const guidesNav = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "guides", "nav.json"), "utf8"),
  ) as MdGuidesNav;
  const baseIndex = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "reference", "base-index.json"), "utf8"),
  ) as MdBaseIndex;

  const sameBundle = prev?.bundleHash === meta.hash;
  const nextFiles = new Set<string>();
  const copyStatic = async (rel: string, srcPath: string) => {
    nextFiles.add(rel);
    const dest = path.join(outDir, ...rel.split("/"));
    if (sameBundle && fs.existsSync(dest) && !isSymlinkSync(dest)) return;
    await writeSafe(outDir, rel, fs.readFileSync(srcPath));
  };
  const writeDynamic = async (rel: string, content: string) => {
    nextFiles.add(rel);
    await writeSafe(outDir, rel, content);
  };

  // 1. Guides & Base API Reference
  const guidesDir = path.join(bundleDir, "guides");
  for (const file of fs
    .readdirSync(guidesDir)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    await copyStatic(`guides/${file}`, path.join(guidesDir, file));
  }
  const baseDir = path.join(bundleDir, "reference", "base");
  for (const entry of fs.readdirSync(baseDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    await copyStatic(`reference/${path.relative(baseDir, abs).split(path.sep).join("/")}`, abs);
  }

  // 2. Active plugins: contributed docs/ dir (DocsModule.entries or PluginLibraryModule.docs),
  //    else minimal runtime overview page (also fallback when a plugin's docs dir is corrupt).
  const pluginIndices: MdPluginIndex[] = [];
  for (const rec of active) {
    let loadedContributed = false;
    if (rec.docsDir) {
      const idxPath = path.join(rec.docsDir, "plugin-index.json");
      try {
        const idxStat = fs.lstatSync(idxPath);
        if (idxStat.isFile() && !idxStat.isSymbolicLink()) {
          const pIndex = JSON.parse(fs.readFileSync(idxPath, "utf8")) as MdPluginIndex;
          const entries: Array<[string, string]> = [];
          for (const entry of fs.readdirSync(rec.docsDir, {
            recursive: true,
            withFileTypes: true,
          })) {
            if (!entry.isFile() || entry.isSymbolicLink() || entry.name === "plugin-index.json")
              continue;
            const abs = path.join(entry.parentPath, entry.name);
            const st = fs.lstatSync(abs);
            if (!st.isFile() || st.isSymbolicLink()) continue;
            const rel = path.relative(rec.docsDir, abs).split(path.sep).join("/");
            if (!isSafeRel(rel)) continue;
            const raw = fs.readFileSync(abs, "utf8");
            entries.push([
              `reference/plugins/${rec.slug}/${rel}`,
              rel === "index.md" ? `${raw.trimEnd()}\n${renderActiveStatusSection(rec)}` : raw,
            ]);
          }
          pluginIndices.push(pIndex);
          for (const [outRel, content] of entries) await writeDynamic(outRel, content);
          loadedContributed = true;
        }
      } catch {
        // fall back to minimal runtime overview if contributed docs are unreadable or malformed
      }
    }
    if (!loadedContributed) {
      const overview = renderMinimalPluginOverview(rec);
      pluginIndices.push(overview.index);
      await writeDynamic(`reference/plugins/${rec.slug}/index.md`, overview.markdown);
    }
  }

  // 3. Dynamic indexes
  for (const [rel, content] of renderDynamicIndexes(
    guidesNav,
    baseIndex,
    pluginIndices,
    active,
    customWorkbenches,
    meta,
  )) {
    await writeDynamic(rel, content);
  }

  // 4. Prune stale managed files without touching unmanaged user files
  for (const oldRel of prev?.files ?? []) {
    if (nextFiles.has(oldRel) || !isSafeRel(oldRel)) continue;
    const full = path.join(outDir, ...oldRel.split("/"));
    if (fs.existsSync(full) && !isSymlinkSync(full)) {
      try {
        assertNoSymlinkUnder(outDir, full);
        fs.unlinkSync(full);
        pruneEmptyDirs(outDir, oldRel);
      } catch {
        // ignore individual unlink failures
      }
    }
  }

  await writeSafe(
    outDir,
    MANAGED_MARKER,
    `${JSON.stringify({ version: 1, fingerprint, bundleHash: meta.hash, activePlugins: active.map((a) => a.packageName), files: [...nextFiles].sort() } satisfies ManagedMarker, null, 2)}\n`,
  );

  return {
    updated: true,
    outDir,
    fileCount: nextFiles.size,
    activePlugins: active.map((a) => a.packageName),
  };
}

/** Creates a serialized, single-flight `DocsSync` instance over the host's runtime ports. */
export function createDocsSync(ports: DocsSyncPorts): DocsSync {
  let inflight: Promise<DocsSyncResult> | null = null;
  let rerunRequested = false;

  const runSerialized = async (): Promise<DocsSyncResult> => {
    if (ports.isDisposed?.()) {
      return {
        updated: false,
        skippedReason: "disposed",
        outDir: path.join(ports.config.root, "docs"),
        fileCount: 0,
        activePlugins: [],
      };
    }
    if (inflight) {
      rerunRequested = true;
      return inflight;
    }
    const run = async (): Promise<DocsSyncResult> => {
      let last: DocsSyncResult = {
        updated: false,
        outDir: path.join(ports.config.root, "docs"),
        fileCount: 0,
        activePlugins: [],
      };
      do {
        rerunRequested = false;
        if (ports.isDisposed?.()) break;
        last = await syncHomeDocs({
          root: ports.config.root,
          assetsDir: ports.hmr.assetsDir(),
          serverPkgDir: ports.serverPackageDir?.() ?? null,
          host: pluginHostFrom(ports.hmr.resources),
          library: ports.library,
          contributed: ports.contributed,
        });
        if (last.updated) {
          ports.log.line(
            `[docs] updated ${last.outDir} (${last.fileCount} files, ${last.activePlugins.length} active plugins)`,
          );
        }
      } while (rerunRequested && !ports.isDisposed?.());
      return last;
    };
    inflight = run().finally(() => {
      inflight = null;
    });
    return inflight;
  };

  return { sync: () => runSerialized() };
}
