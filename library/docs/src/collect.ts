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
import { pluginSlugOf } from "@prismshadow/penguin-library-toolchain/docs-schema";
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
    const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8")) as Record<string, unknown>;
    const hasPenguin = Boolean(
      pkg.penguin && typeof pkg.penguin === "object" && !Array.isArray(pkg.penguin),
    );
    const penguin = hasPenguin ? (pkg.penguin as Record<string, unknown>) : {};
    const hasRawAppCenter = penguin.appCenter !== undefined;
    const appCenterValid =
      !hasRawAppCenter ||
      (Boolean(
        penguin.appCenter &&
        typeof penguin.appCenter === "object" &&
        !Array.isArray(penguin.appCenter),
      ) &&
        ((penguin.appCenter as Record<string, unknown>).show === undefined ||
          typeof (penguin.appCenter as Record<string, unknown>).show === "boolean"));
    const appCenterObj =
      hasRawAppCenter &&
      penguin.appCenter &&
      typeof penguin.appCenter === "object" &&
      !Array.isArray(penguin.appCenter)
        ? (penguin.appCenter as Record<string, unknown>)
        : {};
    let tabCount = 0;
    let firstTabTitle = "";
    for (const rm of Array.isArray(penguin.modules) ? penguin.modules : []) {
      const contribs =
        rm && typeof rm === "object" && (rm as { contributes?: unknown }).contributes;
      if (contribs && typeof contribs === "object") {
        const tabs = (contribs as Record<string, unknown>)["WebModule.sessionTabs"];
        if (Array.isArray(tabs)) {
          tabCount += tabs.length;
          if (!firstTabTitle && typeof tabs[0]?.title === "string") firstTabTitle = tabs[0].title;
        }
      }
    }
    return {
      name,
      agent,
      title:
        (typeof appCenterObj.title === "string" && appCenterObj.title.trim()) ||
        firstTabTitle ||
        name,
      version:
        typeof penguin.version === "string"
          ? penguin.version
          : typeof pkg.version === "string"
            ? pkg.version
            : "",
      appCenter: hasPenguin && appCenterValid && appCenterObj.show !== false,
      tabCount,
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
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const isRec = (v: unknown): v is Record<string, unknown> =>
    Boolean(v && typeof v === "object" && !Array.isArray(v));
  const isStr = (v: unknown): v is string => typeof v === "string";
  if (
    o.version !== 1 ||
    !Array.isArray(o.modules) ||
    !Array.isArray(o.ifaces) ||
    !Array.isArray(o.http) ||
    !Array.isArray(o.cli) ||
    !isRec(o.slotContribs) ||
    (o.workbenches !== undefined && !Array.isArray(o.workbenches)) ||
    (o.systemApps !== undefined && !Array.isArray(o.systemApps)) ||
    (o.sessionWorkbenches !== undefined && !Array.isArray(o.sessionWorkbenches))
  ) {
    return null;
  }
  const ok =
    o.modules.every((m) => isRec(m) && isStr(m.name) && isStr(m.pkg) && isStr(m.relPath)) &&
    o.ifaces.every((i) => isRec(i) && isStr(i.name) && isStr(i.pkg) && isStr(i.relPath)) &&
    o.http.every(
      (h) =>
        isRec(h) &&
        isStr(h.cls) &&
        isStr(h.pkg) &&
        isStr(h.relPath) &&
        Array.isArray(h.prefixes) &&
        h.prefixes.every(isStr),
    ) &&
    o.cli.every((c) => isRec(c) && isStr(c.name) && isStr(c.pkg) && isStr(c.relPath)) &&
    (o.workbenches === undefined ||
      o.workbenches.every((w) => isRec(w) && isStr(w.name) && isStr(w.pkg) && isStr(w.relPath))) &&
    (o.systemApps === undefined ||
      o.systemApps.every((a) => isRec(a) && isStr(a.key) && isStr(a.pkg) && isStr(a.relPath))) &&
    (o.sessionWorkbenches === undefined ||
      o.sessionWorkbenches.every(
        (d) => isRec(d) && isStr(d.kind) && isStr(d.pkg) && isStr(d.relPath),
      ));
  if (!ok) return null;
  const idx = raw as MdPluginIndex;
  const oldPrefix = isStr(o.slug) && o.slug ? `plugins/${o.slug}/` : null;
  const newPrefix = `plugins/${targetSlug}/`;
  const rebase = (p: string): string =>
    oldPrefix && oldPrefix !== newPrefix && p.startsWith(oldPrefix)
      ? `${newPrefix}${p.slice(oldPrefix.length)}`
      : p;
  const slotContribs: MdPluginIndex["slotContribs"] = {};
  for (const [k, list] of Object.entries(idx.slotContribs)) {
    if (!Array.isArray(list) || !list.every((c) => isRec(c) && isStr(c.name) && isStr(c.relPath)))
      return null;
    slotContribs[k] = list.map((c) => ({ ...c, relPath: rebase(c.relPath) }));
  }
  return {
    ...idx,
    slug: targetSlug,
    modules: idx.modules.map((m) => ({ ...m, relPath: rebase(m.relPath) })),
    ifaces: idx.ifaces.map((i) => ({ ...i, relPath: rebase(i.relPath) })),
    http: idx.http.map((h) => ({ ...h, relPath: rebase(h.relPath) })),
    cli: idx.cli.map((c) => ({ ...c, relPath: rebase(c.relPath) })),
    ...(idx.workbenches
      ? { workbenches: idx.workbenches.map((w) => ({ ...w, relPath: rebase(w.relPath) })) }
      : {}),
    ...(idx.systemApps
      ? { systemApps: idx.systemApps.map((a) => ({ ...a, relPath: rebase(a.relPath) })) }
      : {}),
    ...(idx.sessionWorkbenches
      ? {
          sessionWorkbenches: idx.sessionWorkbenches.map((d) => ({
            ...d,
            relPath: rebase(d.relPath),
          })),
        }
      : {}),
    slotContribs,
  };
}
