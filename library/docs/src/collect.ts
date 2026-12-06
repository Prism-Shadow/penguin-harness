import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  agentsDir,
  listInstalledHooks,
  listInstalledMcpServers,
  listInstalledSkills,
  listInstalledWorkbenches,
  projectsDir,
  readPackageJson,
  workbenchesDir,
} from "@prismshadow/penguin-core";
import type { InstalledMcpServer, LibraryPlugin } from "@prismshadow/penguin-core";
import type { Contributed, ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { LoadedPlugin, PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import {
  parseWorkbenchPackageJson,
  pluginSlugOf,
} from "@prismshadow/penguin-library-toolchain/docs-schema";
import type { MdPluginIndex } from "@prismshadow/penguin-library-toolchain/docs-schema";
import { isSafeRel } from "./types.js";
import type { ActivePluginRecord, CustomWorkbenchRecord } from "./types.js";

const DOCS_BUNDLE_NAME = "docs-bundle";

/** Locate the pre-generated base `docs-bundle/` directory shipped beside the server or hot push assets. */
export function resolveDocsBundleDir(
  assetsDir?: string | null,
  serverPkgDir?: string | null,
): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    ...(assetsDir
      ? [
          path.join(assetsDir, DOCS_BUNDLE_NAME),
          path.join(assetsDir, ".unpacked", DOCS_BUNDLE_NAME),
        ]
      : []),
    path.join(here, DOCS_BUNDLE_NAME),
    path.join(here, "..", DOCS_BUNDLE_NAME),
    ...(serverPkgDir
      ? [
          path.join(serverPkgDir, "dist", DOCS_BUNDLE_NAME),
          path.join(serverPkgDir, "..", "docs", "references", "dist", DOCS_BUNDLE_NAME),
        ]
      : []),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, "bundle-meta.json"))) ?? null;
}

function packageDirAbove(file: string | null | undefined): string | null {
  if (!file) return null;
  for (let dir = path.dirname(file); ;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readPkgMeta(dir: string | null): { version?: string; description?: string } {
  if (!dir) return {};
  try {
    const { manifest } = readPackageJson(dir);
    return { version: manifest.version, description: manifest.description };
  } catch {
    return {};
  }
}

function resolveInsideDir(pkgDir: string, relPath: string): string | null {
  if (!isSafeRel(relPath)) return null;
  const full = path.join(pkgDir, ...relPath.split("/"));
  try {
    const st = fs.lstatSync(full);
    if (!st.isDirectory() || st.isSymbolicLink()) return null;
    const realRoot = fs.realpathSync(pkgDir);
    const realTarget = fs.realpathSync(full);
    const rel = path.relative(realRoot, realTarget);
    if (
      !rel ||
      rel === "." ||
      rel === ".." ||
      rel.startsWith(`..${path.sep}`) ||
      path.isAbsolute(rel)
    )
      return null;
    return realTarget;
  } catch {
    return null;
  }
}

/**
 * Maps `DocsModule.entries` contributions delivered by the kernel to their resolved on-disk
 * plugin docs directories, keyed by plugin package specifier.
 */
export function resolveContributedPluginDocs(
  contributed: readonly Contributed[] | undefined,
  host: PluginHost | null | undefined,
): Map<string, string> {
  const out = new Map<string, string>();
  if (!contributed || contributed.length === 0 || !host) return out;
  const ownerByModule = new Map<string, { specifier: string; pkgDir: string }>();
  const walk = (def: ModuleDef, owner: { specifier: string; pkgDir: string }) => {
    ownerByModule.set(def.manifest.name, owner);
    for (const ch of def.children ?? []) walk(ch, owner);
  };
  for (const [specifier, loaded] of host.entries()) {
    const pkgDir = packageDirAbove(loaded.file);
    if (!pkgDir) continue;
    const owner = { specifier, pkgDir };
    for (const d of [...loaded.modules, ...loaded.replaces]) walk(d, owner);
  }
  for (const entry of contributed) {
    const owner = ownerByModule.get(entry.from);
    if (!owner) continue;
    const rel =
      typeof (entry.data as { path?: unknown })?.path === "string"
        ? (entry.data as { path: string }).path
        : "";
    const resolved = resolveInsideDir(owner.pkgDir, rel);
    if (resolved && !out.has(owner.specifier)) out.set(owner.specifier, resolved);
  }
  return out;
}

function readCustomWorkbench(
  wbDir: string,
  name: string,
  agent: string,
): CustomWorkbenchRecord | null {
  if (fs.existsSync(path.join(wbDir, ".plugin.json"))) return null;
  const pkgFile = path.join(wbDir, "package.json");
  if (!fs.existsSync(pkgFile)) return null;
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const parsed = parseWorkbenchPackageJson(raw, name);
    return {
      name,
      agent,
      title: parsed.title,
      version: parsed.version,
      appCenter: parsed.appCenter,
      tabCount: parsed.tabs.length,
    };
  } catch {
    return null;
  }
}

export async function collectRuntimeState(options: {
  root: string;
  host?: PluginHost | null;
  library?: Pick<PluginLibrary, "list"> | null;
  contributed?: readonly Contributed[];
  skipPlugins?: boolean;
}): Promise<{ activePlugins: ActivePluginRecord[]; customWorkbenches: CustomWorkbenchRecord[] }> {
  const { root, host, library, contributed, skipPlugins } = options;
  const byPkg = new Map<string, ActivePluginRecord>();
  const customWorkbenches: CustomWorkbenchRecord[] = [];
  const contributedDocs = skipPlugins
    ? new Map<string, string>()
    : resolveContributedPluginDocs(contributed, host);

  const libByName = new Map<string, LibraryPlugin>();
  const libByPkg = new Map<string, LibraryPlugin>();
  const libBySkill = new Map<string, LibraryPlugin[]>();
  if (!skipPlugins) {
    for (const lp of library ? library.list() : []) {
      libByName.set(lp.name, lp);
      libByPkg.set(lp.packageName, lp);
      for (const sk of lp.skills ?? []) {
        (libBySkill.get(sk.name) ?? libBySkill.set(sk.name, []).get(sk.name)!).push(lp);
      }
    }
  }

  const pickDocsDir = (
    pkgName: string,
    specifier?: string,
    lp?: LibraryPlugin,
  ): string | undefined => {
    const fromSlot =
      (specifier ? contributedDocs.get(specifier) : undefined) ?? contributedDocs.get(pkgName);
    if (fromSlot) return fromSlot;
    return lp?.docsDir && fs.existsSync(lp.docsDir) ? lp.docsDir : undefined;
  };

  const ensure = (
    pkgName: string,
    lp?: LibraryPlugin,
    loaded?: LoadedPlugin,
    specifier?: string,
  ): ActivePluginRecord => {
    let rec = byPkg.get(pkgName);
    const docsDir = pickDocsDir(pkgName, specifier, lp);
    if (!rec) {
      const meta = readPkgMeta(packageDirAbove(loaded?.file));
      rec = {
        packageName: pkgName,
        slug: pluginSlugOf(pkgName),
        name:
          lp?.name ?? (pkgName.includes("/") ? pkgName.slice(pkgName.indexOf("/") + 1) : pkgName),
        version: lp?.version || meta.version || "",
        ...(lp?.title ? { title: lp.title } : {}),
        description: lp?.description || meta.description || "",
        serverModules: false,
        skills: [],
        hooks: false,
        workbenches: [],
        mcpServers: [],
        agents: [],
        ...(docsDir ? { docsDir } : {}),
        ...(loaded ? { loaded } : {}),
        ...(lp ? { library: lp } : {}),
      };
      byPkg.set(pkgName, rec);
    } else {
      if (docsDir && !rec.docsDir) rec.docsDir = docsDir;
      if (loaded && !rec.loaded) rec.loaded = loaded;
      if (lp && !rec.library) {
        rec.library = lp;
        if (!rec.version && lp.version) rec.version = lp.version;
        if (!rec.title && lp.title) rec.title = lp.title;
        if (!rec.description && lp.description) rec.description = lp.description;
      }
    }
    return rec;
  };

  if (!skipPlugins && host) {
    const disabled = new Set<string>();
    if (typeof host.unsatisfied === "function") {
      for (const [spec, info] of host.unsatisfied()) if (info.disabled) disabled.add(spec);
    }
    for (const [spec, loaded] of host.entries()) {
      if (disabled.has(spec)) continue;
      const lp = libByPkg.get(spec) ?? libByName.get(spec);
      ensure(lp?.packageName ?? spec, lp, loaded, spec).serverModules = true;
    }
  }

  const pRoot = projectsDir(root);
  if (fs.existsSync(pRoot)) {
    const projects = await fsp.readdir(pRoot, { withFileTypes: true }).catch(() => []);
    for (const pEnt of projects) {
      if (!pEnt.isDirectory()) continue;
      const agents = await fsp
        .readdir(agentsDir(root, pEnt.name), { withFileTypes: true })
        .catch(() => []);
      for (const aEnt of agents) {
        if (!aEnt.isDirectory()) continue;
        const agentRef = `${pEnt.name}/${aEnt.name}`;

        const wbRoot = workbenchesDir(root, pEnt.name, aEnt.name);
        if (fs.existsSync(wbRoot)) {
          const wbDirs = await fsp.readdir(wbRoot, { withFileTypes: true }).catch(() => []);
          for (const d of wbDirs) {
            if (!d.isDirectory() || d.name.startsWith(".")) continue;
            const custom = readCustomWorkbench(path.join(wbRoot, d.name), d.name, agentRef);
            if (custom) customWorkbenches.push(custom);
          }
        }

        if (skipPlugins) continue;
        const [skills, hooks, mcpServers, workbenches] = await Promise.all([
          listInstalledSkills(root, pEnt.name, aEnt.name).catch(() => []),
          listInstalledHooks(root, pEnt.name, aEnt.name).catch(() => []),
          listInstalledMcpServers(root, pEnt.name, aEnt.name).catch((): InstalledMcpServer[] => []),
          listInstalledWorkbenches(root, pEnt.name, aEnt.name).catch(() => []),
        ]);
        const add = (arr: string[], v: string) => {
          if (!arr.includes(v)) arr.push(v);
        };
        for (const wb of workbenches) {
          if (!wb.plugin) continue;
          const lp = libByName.get(wb.plugin) ?? libByPkg.get(wb.plugin);
          const rec = ensure(lp?.packageName ?? wb.plugin, lp);
          add(rec.workbenches, wb.name);
          add(rec.agents, agentRef);
        }
        for (const srv of mcpServers) {
          const pn = srv.entry.plugin;
          if (!pn) continue;
          const lp = libByName.get(pn) ?? libByPkg.get(pn);
          const rec = ensure(lp?.packageName ?? pn, lp);
          add(rec.mcpServers, srv.entry.name);
          add(rec.agents, agentRef);
        }
        for (const hook of hooks) {
          const lp = libByName.get(hook.name) ?? libByPkg.get(hook.name);
          if (!lp) continue;
          const rec = ensure(lp.packageName, lp);
          rec.hooks = true;
          add(rec.agents, agentRef);
        }
        for (const sk of skills) {
          for (const lp of libBySkill.get(sk.name) ?? []) {
            const rec = ensure(lp.packageName, lp);
            add(rec.skills, sk.name);
            add(rec.agents, agentRef);
          }
        }
      }
    }
  }

  for (const rec of byPkg.values()) {
    rec.skills.sort();
    rec.workbenches.sort();
    rec.mcpServers.sort();
    rec.agents.sort();
  }
  return {
    activePlugins: [...byPkg.values()].sort((a, b) => a.packageName.localeCompare(b.packageName)),
    customWorkbenches: customWorkbenches.sort((a, b) =>
      `${a.agent}/${a.name}`.localeCompare(`${b.agent}/${b.name}`),
    ),
  };
}

/** Collects all currently active plugins on this server (loaded server modules + installed Agent content). */
export async function collectActivePlugins(options: {
  root: string;
  host?: PluginHost | null;
  library?: Pick<PluginLibrary, "list"> | null;
  contributed?: readonly Contributed[];
}): Promise<ActivePluginRecord[]> {
  return (await collectRuntimeState(options)).activePlugins;
}

/** Validates a loaded `plugin-index.json` shape and rebases any `plugins/<oldSlug>/` links to `targetSlug`. */
export function validateAndRebasePluginIndex(
  raw: unknown,
  targetSlug: string,
): MdPluginIndex | null {
  const isRec = (v: unknown): v is Record<string, unknown> =>
    Boolean(v && typeof v === "object" && !Array.isArray(v));
  const isStr = (v: unknown): v is string => typeof v === "string";
  if (!isRec(raw) || raw.version !== 1 || !isRec(raw.slotContribs)) return null;

  const oldPrefix = isStr(raw.slug) && raw.slug ? `plugins/${raw.slug}/` : null;
  const newPrefix = `plugins/${targetSlug}/`;
  const rebase = (p: string): string =>
    oldPrefix && oldPrefix !== newPrefix && p.startsWith(oldPrefix)
      ? `${newPrefix}${p.slice(oldPrefix.length)}`
      : p;
  const rebaseList = <T extends { relPath: string }>(
    val: unknown,
    reqKeys: readonly string[],
    optional = false,
  ): T[] | undefined | null => {
    if (optional && val === undefined) return undefined;
    if (!Array.isArray(val)) return null;
    const out: T[] = [];
    for (const item of val) {
      if (!isRec(item) || !isStr(item.relPath) || !reqKeys.every((k) => isStr(item[k])))
        return null;
      out.push({ ...item, relPath: rebase(item.relPath) } as unknown as T);
    }
    return out;
  };

  const modules = rebaseList<MdPluginIndex["modules"][number]>(raw.modules, ["name", "pkg"]);
  const ifaces = rebaseList<MdPluginIndex["ifaces"][number]>(raw.ifaces, ["name", "pkg"]);
  const http = rebaseList<MdPluginIndex["http"][number]>(raw.http, ["cls", "pkg"]);
  const cli = rebaseList<MdPluginIndex["cli"][number]>(raw.cli, ["name", "pkg"]);
  const workbenches = rebaseList<NonNullable<MdPluginIndex["workbenches"]>[number]>(
    raw.workbenches,
    ["name", "pkg"],
    true,
  );
  const systemApps = rebaseList<NonNullable<MdPluginIndex["systemApps"]>[number]>(
    raw.systemApps,
    ["key", "pkg"],
    true,
  );
  const sessionWorkbenches = rebaseList<NonNullable<MdPluginIndex["sessionWorkbenches"]>[number]>(
    raw.sessionWorkbenches,
    ["kind", "pkg"],
    true,
  );
  if (
    !modules ||
    !ifaces ||
    !http ||
    !cli ||
    workbenches === null ||
    systemApps === null ||
    sessionWorkbenches === null ||
    !http.every((h) => Array.isArray(h.prefixes) && h.prefixes.every(isStr))
  ) {
    return null;
  }

  const slotContribs: MdPluginIndex["slotContribs"] = {};
  for (const [k, list] of Object.entries(raw.slotContribs)) {
    const mapped = rebaseList<MdPluginIndex["slotContribs"][string][number]>(list, ["name"]);
    if (!mapped) return null;
    slotContribs[k] = mapped;
  }
  return {
    ...(raw as unknown as MdPluginIndex),
    slug: targetSlug,
    modules,
    ifaces,
    http,
    cli,
    ...(workbenches ? { workbenches } : {}),
    ...(systemApps ? { systemApps } : {}),
    ...(sessionWorkbenches ? { sessionWorkbenches } : {}),
    slotContribs,
  };
}
