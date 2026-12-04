/**
 * Hot-updates `$PENGUIN_HOME/docs` to reflect the running build's guides, base API reference,
 * and currently active plugins (loaded server module plugins from `PluginHost` + Agent-installed
 * Skill / Hook / Workbench / MCP plugins).
 *
 * Plugin docs are collected via first-class contribution slots:
 * 1. `DocsModule.entries` — contributed by booted server-module plugins and delivered via kernel slots.
 * 2. `PluginLibraryModule.docs` — declared statically in `ifaces.json` and read via `PluginLibrary`.
 * Legacy/external plugins without a docs contribution fall back to runtime manifest + `ifaces.json` synthesis.
 */
import { createHash, randomBytes } from "node:crypto";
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
  workbenchesDir,
} from "@prismshadow/penguin-core";
import type { InstalledMcpServer, LibraryPlugin } from "@prismshadow/penguin-core";
import { Interface } from "@prismshadow/penguin-core/kernel";
import type {
  Contributed,
  IfaceTable,
  ModuleDef,
  Resources,
} from "@prismshadow/penguin-core/kernel";
import type { DocsContribution } from "@prismshadow/penguin-core/plugin";
import { pluginHostFrom } from "@prismshadow/penguin-library-plugin/host";
import type { LoadedPlugin, PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";

const DOCS_BUNDLE_NAME = "docs-bundle";
const MANAGED_MARKER = ".penguin-docs-managed.json";

/** Contribution slot hosted by `DocsModule` (`DocsModule.entries`). */
export interface DocsSyncSlots {
  /** Pre-generated Markdown reference docs directory shipped inside an active plugin package. */
  entries: DocsContribution;
}

/** Public interface for triggering a `$PENGUIN_HOME/docs` hot-update after plugin mutations. */
@Interface("@prismshadow/penguin-server#DocsSync")
export abstract class DocsSync {
  /** Re-evaluates active plugins and atomically updates `$PENGUIN_HOME/docs` if anything changed. */
  abstract sync(): Promise<DocsSyncResult>;
}

export interface DocsSyncResult {
  updated: boolean;
  skippedReason?: string;
  outDir: string;
  fileCount: number;
  activePlugins: string[];
}

export interface DocsSyncPorts {
  config: { readonly root: string };
  hmr: { readonly resources: Resources; assetsDir(): string | null };
  library: Pick<PluginLibrary, "list">;
  log: { line(text: string): void };
  serverPackageDir?: () => string | null;
  contributed?: readonly Contributed[];
}

interface MdModuleSummary {
  name: string;
  pkg: string;
  area: string;
  summary: string;
  relPath: string;
}

interface MdIfaceSummary {
  name: string;
  pkg: string;
  area: string;
  memberCount: number;
  summary: string;
  relPath: string;
}

interface MdHttpSummary {
  cls: string;
  pkg: string;
  prefixes: string[];
  endpointCount: number;
  summary: string;
  relPath: string;
}

interface MdCliSummary {
  name: string;
  pkg: string;
  subcommandCount: number;
  brief: string;
  relPath: string;
}

interface MdSlotContributorSummary {
  name: string;
  pkg: string;
  relPath: string;
  count: number;
}

interface MdSlotSummary {
  key: string;
  anchor: string;
  host: string;
  pkg: string;
  file: string;
  line: number;
  data: string;
  code: string | null;
  summary: string;
  contributors: MdSlotContributorSummary[];
}

interface MdSystemAppSummary {
  key: string;
  title: string;
  path: string;
  order: number;
  admin: boolean;
  pkg: string;
  moduleName: string;
  relPath: string;
  summary: string;
}

interface MdSessionWorkbenchSummary {
  kind: string;
  title: string;
  order: number;
  appCenterDirectory: boolean;
  pkg: string;
  moduleName: string;
  relPath: string;
  summary: string;
}

interface MdBaseIndex {
  version: 1;
  git: { sha: string; shortDate: string };
  kernelCount: number;
  modules: MdModuleSummary[];
  ifaces: MdIfaceSummary[];
  http: MdHttpSummary[];
  cli: MdCliSummary[];
  slots: MdSlotSummary[];
  systemApps?: MdSystemAppSummary[];
  sessionWorkbenches?: MdSessionWorkbenchSummary[];
}

interface MdWorkbenchSummary {
  name: string;
  pkg: string;
  title: string;
  version: string;
  appCenter: boolean;
  tabCount: number;
  summary: string;
  relPath: string;
}

interface MdPluginIndex {
  version: 1;
  pkg: string;
  slug: string;
  componentCount: number;
  modules: MdModuleSummary[];
  ifaces: MdIfaceSummary[];
  http: MdHttpSummary[];
  cli: MdCliSummary[];
  workbenches?: MdWorkbenchSummary[];
  systemApps?: MdSystemAppSummary[];
  sessionWorkbenches?: MdSessionWorkbenchSummary[];
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}

interface CustomWorkbenchRecord {
  name: string;
  agent: string;
  title: string;
  version: string;
  appCenter: boolean;
  tabCount: number;
}

interface MdGuidePageEntry {
  slug: string;
  title: string;
  description: string;
  children?: MdGuidePageEntry[];
}

interface MdGuidesNav {
  version: 1;
  sections: Array<{ id: string; title: string; pages: MdGuidePageEntry[] }>;
}

interface BundleMeta {
  version: 1;
  gitSha: string;
  shortDate: string;
  hash: string;
}

interface ManagedMarker {
  version: 1;
  fingerprint: string;
  bundleHash: string;
  activePlugins: string[];
  files: string[];
}

export interface ActivePluginRecord {
  packageName: string;
  slug: string;
  name: string;
  version: string;
  title?: string;
  description: string;
  serverModules: boolean;
  skills: string[];
  hooks: boolean;
  workbenches: string[];
  mcpServers: string[];
  agents: string[];
  /** Absolute directory holding pre-generated plugin Markdown docs (`index.md` + `plugin-index.json`), when contributed. */
  docsDir?: string;
  loaded?: LoadedPlugin;
  library?: LibraryPlugin;
}

const WINDOWS_RESERVED = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/** Deterministic, path-safe directory slug for a plugin npm package name. */
export function pluginSlugOf(pkgName: string): string {
  const stripped = pkgName.startsWith("@penguinharness/")
    ? pkgName.slice("@penguinharness/".length)
    : pkgName.replace(/^@/, "").replaceAll("/", "-");
  let slug =
    stripped
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "plugin";
  if (WINDOWS_RESERVED.has(slug.split(".")[0]?.toLowerCase() ?? "")) slug = `_${slug}`;
  return slug;
}

function escCell(raw: string): string {
  return raw
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function mdTable(headers: string[], rows: string[][]): string {
  if (rows.length === 0) return "";
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

function isSafeRel(rel: string): boolean {
  return (
    rel.length > 0 &&
    !path.isAbsolute(rel) &&
    rel.split("/").every((s) => s !== "" && s !== "." && s !== ".." && !s.includes("\\"))
  );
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
    if (isSymlinkSync(cur))
      throw new Error(`Refusing to traverse symlink inside docs root: ${cur}`);
  }
}

function writeAtomicSafe(rootDir: string, rel: string, content: string | Buffer): void {
  if (!isSafeRel(rel)) throw new Error(`Invalid relative docs path: ${rel}`);
  const full = path.join(rootDir, ...rel.split("/"));
  assertNoSymlinkUnder(rootDir, full);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  assertNoSymlinkUnder(rootDir, full);
  const tmp = `${full}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, full);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // best effort cleanup
    }
    throw err;
  }
}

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

function readPackageMeta(dir: string | null): { version?: string; description?: string } {
  if (!dir) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as {
      version?: unknown;
      description?: unknown;
    };
    return {
      ...(typeof raw.version === "string" ? { version: raw.version } : {}),
      ...(typeof raw.description === "string" ? { description: raw.description } : {}),
    };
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
    return full;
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

/**
 * Collects all currently active plugins on this server:
 * 1. Active server module plugins from `PluginHost` (excluding disabled unsatisfied ones).
 * 2. Installed Skill / Hook / Workbench / MCP plugins across all Projects & Agents.
 */
export async function collectActivePlugins(options: {
  root: string;
  host?: PluginHost | null;
  library?: Pick<PluginLibrary, "list"> | null;
  contributed?: readonly Contributed[];
}): Promise<ActivePluginRecord[]> {
  const { root, host, library, contributed } = options;
  const byPkg = new Map<string, ActivePluginRecord>();
  const contributedDocs = resolveContributedPluginDocs(contributed, host);

  const libByName = new Map<string, LibraryPlugin>();
  const libByPkg = new Map<string, LibraryPlugin>();
  const libBySkill = new Map<string, LibraryPlugin[]>();
  for (const lp of library ? library.list() : []) {
    libByName.set(lp.name, lp);
    libByPkg.set(lp.packageName, lp);
    for (const sk of lp.skills ?? []) {
      (libBySkill.get(sk.name) ?? libBySkill.set(sk.name, []).get(sk.name)!).push(lp);
    }
  }

  const pickDocsDir = (
    pkgName: string,
    specifier?: string,
    lp?: LibraryPlugin,
    loaded?: LoadedPlugin,
  ): string | undefined => {
    const fromSlot =
      (specifier ? contributedDocs.get(specifier) : undefined) ?? contributedDocs.get(pkgName);
    if (fromSlot) return fromSlot;
    if (lp?.docsDir && fs.existsSync(lp.docsDir)) return lp.docsDir;
    const pkgDir = packageDirAbove(loaded?.file);
    if (pkgDir) {
      const conventional = resolveInsideDir(pkgDir, "docs");
      if (conventional && fs.existsSync(path.join(conventional, "plugin-index.json")))
        return conventional;
    }
    return undefined;
  };

  const ensure = (
    pkgName: string,
    lp?: LibraryPlugin,
    loaded?: LoadedPlugin,
    specifier?: string,
  ): ActivePluginRecord => {
    let rec = byPkg.get(pkgName);
    const docsDir = pickDocsDir(pkgName, specifier, lp, loaded);
    if (!rec) {
      const meta = readPackageMeta(packageDirAbove(loaded?.file));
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

  if (host) {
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
  return [...byPkg.values()].sort((a, b) => a.packageName.localeCompare(b.packageName));
}

function renderActiveStatusSection(rec: ActivePluginRecord): string {
  const surfaces = [
    ...(rec.serverModules ? ["server modules"] : []),
    ...(rec.skills.length > 0 ? [`skills (${rec.skills.join(", ")})`] : []),
    ...(rec.hooks ? ["hooks"] : []),
    ...(rec.workbenches.length > 0 ? [`workbenches (${rec.workbenches.join(", ")})`] : []),
    ...(rec.mcpServers.length > 0 ? [`MCP servers (${rec.mcpServers.join(", ")})`] : []),
  ];
  return [
    "",
    "## Active Runtime Status",
    "",
    ...(rec.version ? [`- **Version:** \`${rec.version}\``] : []),
    `- **Active surfaces:** ${surfaces.join(" · ") || "loaded"}`,
    ...(rec.agents.length > 0
      ? [`- **Installed on agents:** ${rec.agents.map((a) => `\`${a}\``).join(", ")}`]
      : []),
    "",
  ].join("\n");
}

function synthesizeExternalPluginDocs(rec: ActivePluginRecord): {
  index: MdPluginIndex;
  markdown: string;
} {
  const relPath = `plugins/${rec.slug}/index.md`;
  const lines = [`# Plugin: \`${rec.packageName}\``, ""];
  const meta = [
    ...(rec.title ? [`**Title:** ${rec.title}`] : []),
    ...(rec.version ? [`**Version:** \`${rec.version}\``] : []),
    ...(rec.library?.category ? [`**Category:** \`${rec.library.category}\``] : []),
  ];
  if (meta.length > 0) lines.push(meta.join(" · "), "");
  if (rec.description) lines.push(rec.description, "");

  const modules: MdModuleSummary[] = [];
  const ifaces: MdIfaceSummary[] = [];
  const http: MdHttpSummary[] = [];
  const cli: MdCliSummary[] = [];
  const slotContribs: Record<string, MdSlotContributorSummary[]> = {};

  const defs: ModuleDef[] = [];
  const walk = (d: ModuleDef) => {
    defs.push(d);
    for (const ch of d.children ?? []) walk(ch);
  };
  for (const d of [...(rec.loaded?.modules ?? []), ...(rec.loaded?.replaces ?? [])]) walk(d);

  if (defs.length > 0) {
    lines.push(
      "## Runtime Modules",
      "",
      mdTable(
        ["Module", "Provides", "Requires", "Contributes"],
        defs.map((d) => [
          `\`${escCell(d.manifest.name)}\``,
          Object.keys(d.manifest.provides ?? {})
            .map((p) => `\`${p}\``)
            .join(", ") || "—",
          Object.keys(d.manifest.requires ?? {})
            .map((r) => `\`${r}\``)
            .join(", ") || "—",
          Object.keys(d.manifest.contributes ?? {})
            .map((s) => `\`${s}\``)
            .join(", ") || "—",
        ]),
      ),
      "",
    );
    for (const d of defs) {
      const m = d.manifest;
      modules.push({
        name: m.name,
        pkg: rec.packageName,
        area: "plugin",
        summary: rec.description,
        relPath,
      });
      for (const [slotKey, entries] of Object.entries(m.contributes ?? {})) {
        const list = Array.isArray(entries) ? entries : [];
        (slotContribs[slotKey] ??= []).push({
          name: m.name,
          pkg: rec.packageName,
          relPath,
          count: list.length,
        });
        if (slotKey === "HttpModule.routes" && list.length > 0) {
          http.push({
            cls: m.name,
            pkg: rec.packageName,
            prefixes: list.map((e) => String((e as Record<string, unknown>)?.prefix ?? "/")),
            endpointCount: 0,
            summary: rec.description,
            relPath,
          });
        }
        if (
          (slotKey === "CliCommandsModule.commands" ||
            slotKey === "ShippedCommandsModule.commands" ||
            slotKey === "PluginCliCommandsProvider.commands") &&
          list.length > 0
        ) {
          for (const raw of list) {
            const e = raw as Record<string, unknown>;
            const sum = e.summary as { en?: string } | string | undefined;
            cli.push({
              name: String(e.key ?? e.name ?? m.name),
              pkg: rec.packageName,
              subcommandCount: 0,
              brief: typeof sum === "string" ? sum : (sum?.en ?? rec.description),
              relPath,
            });
          }
        }
      }
    }
  }

  const table: IfaceTable | undefined = rec.loaded?.ifaces;
  const ownIfaces = Object.entries(table?.ifaces ?? {}).filter(([k]) =>
    k.startsWith(`${rec.packageName}#`),
  );
  if (ownIfaces.length > 0) {
    lines.push(
      "## Interfaces (`ifaces.json`)",
      "",
      mdTable(
        ["Interface", "Methods", "Fields"],
        ownIfaces.map(([, decl]) => {
          const methods = Object.keys(decl.methods ?? {});
          const fields = Object.keys(decl.fields ?? {});
          ifaces.push({
            name: decl.name,
            pkg: rec.packageName,
            area: "plugin",
            memberCount: methods.length + fields.length,
            summary: "",
            relPath,
          });
          return [
            `\`${escCell(decl.name)}\``,
            methods.map((m) => `\`${m}()\``).join(", ") || "—",
            fields.map((f) => `\`${f}\``).join(", ") || "—",
          ];
        }),
      ),
      "",
    );
  }

  if (rec.library?.skills.length) {
    lines.push(
      "## Skills",
      "",
      ...rec.library.skills.map(
        (s) => `- \`${s.name}\`${s.description ? ` — ${s.description}` : ""}`,
      ),
      "",
    );
  }
  if (rec.library?.workbenches?.length) {
    lines.push(
      "## Workbenches",
      "",
      ...rec.library.workbenches.map(
        (w) => `- \`${w.name}\`${w.version ? ` (v${w.version})` : ""}`,
      ),
      "",
    );
  }
  if (rec.library?.mcpServers.length) {
    lines.push("## MCP Servers", "", ...rec.library.mcpServers.map((s) => `- \`${s.name}\``), "");
  }
  lines.push(renderActiveStatusSection(rec).trimEnd(), "");

  return {
    markdown: `${lines.join("\n").trimEnd()}\n`,
    index: {
      version: 1,
      pkg: rec.packageName,
      slug: rec.slug,
      componentCount: 0,
      modules,
      ifaces,
      http,
      cli,
      slotContribs,
    },
  };
}

async function collectCustomWorkbenches(root: string): Promise<CustomWorkbenchRecord[]> {
  const out: CustomWorkbenchRecord[] = [];
  const pRoot = projectsDir(root);
  if (!fs.existsSync(pRoot)) return out;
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
      if (!fs.existsSync(wbRoot)) continue;
      const entries = await fsp.readdir(wbRoot, { withFileTypes: true }).catch(() => []);
      for (const wbEnt of entries) {
        if (!wbEnt.isDirectory() || wbEnt.name.startsWith(".")) continue;
        const wbDir = path.join(wbRoot, wbEnt.name);
        // Skip plugin-owned workbenches (those carry a `.plugin.json` receipt and are listed under plugin workbenches).
        if (fs.existsSync(path.join(wbDir, ".plugin.json"))) continue;
        const pkgFile = path.join(wbDir, "package.json");
        if (!fs.existsSync(pkgFile)) continue;
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8")) as Record<string, unknown>;
          const penguin =
            pkg.penguin && typeof pkg.penguin === "object"
              ? (pkg.penguin as Record<string, unknown>)
              : {};
          const appCenterObj =
            penguin.appCenter && typeof penguin.appCenter === "object"
              ? (penguin.appCenter as Record<string, unknown>)
              : {};
          const rawMods = Array.isArray(penguin.modules) ? penguin.modules : [];
          let tabCount = 0;
          let firstTabTitle = "";
          for (const rm of rawMods) {
            const contribs =
              rm && typeof rm === "object" && (rm as { contributes?: unknown }).contributes;
            if (contribs && typeof contribs === "object") {
              const tabs = (contribs as Record<string, unknown>)["WebModule.sessionTabs"];
              if (Array.isArray(tabs)) {
                tabCount += tabs.length;
                if (!firstTabTitle && typeof tabs[0]?.title === "string") {
                  firstTabTitle = tabs[0].title;
                }
              }
            }
          }
          out.push({
            name: wbEnt.name,
            agent: agentRef,
            title:
              (typeof appCenterObj.title === "string" && appCenterObj.title.trim()) ||
              firstTabTitle ||
              wbEnt.name,
            version:
              typeof penguin.version === "string"
                ? penguin.version
                : typeof pkg.version === "string"
                  ? pkg.version
                  : "",
            appCenter: appCenterObj.show === true,
            tabCount,
          });
        } catch {
          // ignore unreadable custom workbench package.json
        }
      }
    }
  }
  return out.sort((a, b) => `${a.agent}/${a.name}`.localeCompare(`${b.agent}/${b.name}`));
}

function renderDynamicIndexes(
  nav: MdGuidesNav,
  base: MdBaseIndex,
  plugins: readonly MdPluginIndex[],
  active: readonly ActivePluginRecord[],
  customWorkbenches: readonly CustomWorkbenchRecord[],
  meta: BundleMeta,
): Map<string, string> {
  const out = new Map<string, string>();
  const allMods = [...base.modules, ...plugins.flatMap((p) => p.modules)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const allIfaces = [...base.ifaces, ...plugins.flatMap((p) => p.ifaces)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const allHttp = [...base.http, ...plugins.flatMap((p) => p.http)].sort((a, b) =>
    a.cls.localeCompare(b.cls),
  );
  const allCli = [...base.cli, ...plugins.flatMap((p) => p.cli)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const allSystemApps = [
    ...(base.systemApps ?? []),
    ...plugins.flatMap((p) => p.systemApps ?? []),
  ].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  const allSessionWorkbenches = [
    ...(base.sessionWorkbenches ?? []),
    ...plugins.flatMap((p) => p.sessionWorkbenches ?? []),
  ].sort((a, b) => a.order - b.order || a.kind.localeCompare(b.kind));
  const allPluginWorkbenches = plugins
    .flatMap((p) => p.workbenches ?? [])
    .sort((a, b) => a.name.localeCompare(b.name));
  const totalWorkbenches =
    allSystemApps.length +
    allSessionWorkbenches.length +
    allPluginWorkbenches.length +
    customWorkbenches.length;

  const guideLines = ["# PenguinHarness Guides", ""];
  for (const sec of nav.sections) {
    const rows: string[][] = [];
    const pushPage = (p: MdGuidePageEntry, indent: string) => {
      rows.push([`${indent}[${escCell(p.title)}](./${p.slug}.md)`, escCell(p.description)]);
      for (const ch of p.children ?? []) pushPage(ch, "↳ ");
    };
    for (const p of sec.pages) pushPage(p, "");
    guideLines.push(`## ${sec.title}`, "", mdTable(["Page", "Description"], rows), "");
  }
  out.set("guides/index.md", `${guideLines.join("\n").trimEnd()}\n`);

  out.set(
    "reference/modules/index.md",
    `# Modules Reference\n\nTotal active modules: **${allMods.length}**\n\n${mdTable(
      ["Module", "Area", "Package", "Summary"],
      allMods.map((m) => [
        `[\`${escCell(m.name)}\`](../${m.relPath})`,
        `\`${m.area}\``,
        `\`${escCell(m.pkg)}\``,
        escCell(m.summary),
      ]),
    )}\n`,
  );
  out.set(
    "reference/interfaces/index.md",
    `# Interfaces Reference\n\nTotal active interfaces: **${allIfaces.length}**\n\n${mdTable(
      ["Interface", "Area", "Package", "Members", "Summary"],
      allIfaces.map((it) => [
        `[\`${escCell(it.name)}\`](../${it.relPath})`,
        `\`${it.area}\``,
        `\`${escCell(it.pkg)}\``,
        String(it.memberCount),
        escCell(it.summary),
      ]),
    )}\n`,
  );
  out.set(
    "reference/apis/index.md",
    [
      "# External APIs Reference (HTTP & CLI)",
      "",
      `HTTP route groups: **${allHttp.length}** · CLI commands: **${allCli.length}**`,
      "",
      "## HTTP Route Groups",
      "",
      mdTable(
        ["Route Group", "Package", "Prefixes", "Endpoints", "Summary"],
        allHttp.map((h) => [
          `[\`${escCell(h.cls)}\`](../${h.relPath})`,
          `\`${escCell(h.pkg)}\``,
          h.prefixes.map((p) => `\`${p}\``).join(", ") || "—",
          String(h.endpointCount),
          escCell(h.summary),
        ]),
      ),
      "",
      "## CLI Commands",
      "",
      mdTable(
        ["Command", "Package", "Subcommands", "Summary"],
        allCli.map((c) => [
          `[\`penguin ${escCell(c.name.split(".").join(" "))}\`](../${c.relPath})`,
          `\`${escCell(c.pkg)}\``,
          String(c.subcommandCount),
          escCell(c.brief),
        ]),
      ),
      "",
    ].join("\n"),
  );

  const slotLines = ["# Contribution Slots", "", `Total slots: **${base.slots.length}**`, ""];
  for (const slot of base.slots) {
    const contribs = [
      ...slot.contributors,
      ...plugins.flatMap((p) => p.slotContribs[slot.key] ?? []),
    ];
    slotLines.push(
      `<a id="${slot.anchor}"></a>`,
      `## \`${slot.key}\``,
      "",
      `**Host:** \`${slot.host}\` · **Package:** \`${slot.pkg}\` · **Source:** \`${slot.file}:${slot.line}\``,
      "",
      ...(slot.summary ? [slot.summary, ""] : []),
      `- **Data type:** \`${slot.data}\``,
      ...(slot.code ? [`- **Bound code type:** \`${slot.code}\``] : []),
      contribs.length > 0
        ? `- **Active contributors (${contribs.length}):** ${contribs
            .map((c) => (c.relPath ? `[\`${c.name}\`](./${c.relPath})` : `\`${c.name}\``))
            .join(", ")}`
        : "- **Active contributors:** none",
      "",
    );
  }
  out.set("reference/contributions.md", `${slotLines.join("\n").trimEnd()}\n`);

  const pluginBody =
    active.length === 0
      ? "_No plugins are currently active._"
      : mdTable(
          ["Plugin", "Version", "Surfaces", "Agents", "Summary"],
          active.map((rec) => {
            const surfaces = [
              ...(rec.serverModules ? ["server"] : []),
              ...(rec.skills.length > 0 ? [`skills(${rec.skills.length})`] : []),
              ...(rec.hooks ? ["hooks"] : []),
              ...(rec.workbenches.length > 0 ? [`workbenches(${rec.workbenches.length})`] : []),
              ...(rec.mcpServers.length > 0 ? [`mcp(${rec.mcpServers.length})`] : []),
            ];
            return [
              `[\`${escCell(rec.packageName)}\`](./${rec.slug}/index.md)`,
              rec.version ? `\`${escCell(rec.version)}\`` : "—",
              escCell(surfaces.join(", ") || "loaded"),
              String(rec.agents.length),
              escCell(rec.description),
            ];
          }),
        );
  out.set(
    "reference/plugins/index.md",
    `# Active Plugins\n\nActive plugins: **${active.length}**\n\n${pluginBody}\n`,
  );

  const wbLines = [
    "# Workbenches & System Apps Reference",
    "",
    `System apps: **${allSystemApps.length}** · Session workbenches: **${allSessionWorkbenches.length}** · Plugin workbenches: **${allPluginWorkbenches.length}** · Custom agent workbenches: **${customWorkbenches.length}**`,
    "",
    "## System Apps (App Center)",
    "",
    allSystemApps.length === 0
      ? "_No system apps registered._"
      : mdTable(
          ["Key", "Title", "Route", "Visibility", "Package", "Module", "Summary"],
          allSystemApps.map((a) => [
            `\`${escCell(a.key)}\``,
            escCell(a.title),
            a.path ? `\`${escCell(a.path)}\`` : "—",
            a.admin ? "admin" : "everyone",
            `\`${escCell(a.pkg)}\``,
            a.relPath
              ? `[\`${escCell(a.moduleName)}\`](../${a.relPath})`
              : `\`${escCell(a.moduleName)}\``,
            escCell(a.summary),
          ]),
        ),
    "",
    "## Session Workbenches (Dock Panels)",
    "",
    allSessionWorkbenches.length === 0
      ? "_No session workbenches registered._"
      : mdTable(
          ["Kind", "Title", "App Center Directory", "Package", "Module", "Summary"],
          allSessionWorkbenches.map((d) => [
            `\`${escCell(d.kind)}\``,
            escCell(d.title),
            d.appCenterDirectory ? "yes" : "no",
            `\`${escCell(d.pkg)}\``,
            d.relPath
              ? `[\`${escCell(d.moduleName)}\`](../${d.relPath})`
              : `\`${escCell(d.moduleName)}\``,
            escCell(d.summary),
          ]),
        ),
    "",
    "## Active Plugin Workbenches",
    "",
    allPluginWorkbenches.length === 0
      ? "_No plugin workbenches are currently active._"
      : mdTable(
          ["Workbench", "Title", "Plugin", "Version", "App Center", "Tabs", "Summary"],
          allPluginWorkbenches.map((wb) => [
            `[\`${escCell(wb.name)}\`](../${wb.relPath})`,
            escCell(wb.title),
            `\`${escCell(wb.pkg)}\``,
            wb.version ? `\`${escCell(wb.version)}\`` : "—",
            wb.appCenter ? "yes" : "no",
            String(wb.tabCount),
            escCell(wb.summary),
          ]),
        ),
    "",
    ...(customWorkbenches.length > 0
      ? [
          "## Custom Agent Workbenches",
          "",
          mdTable(
            ["Workbench", "Title", "Agent", "Version", "App Center", "Tabs"],
            customWorkbenches.map((wb) => [
              `\`${escCell(wb.name)}\``,
              escCell(wb.title),
              `\`${escCell(wb.agent)}\``,
              wb.version ? `\`${escCell(wb.version)}\`` : "—",
              wb.appCenter ? "yes" : "no",
              String(wb.tabCount),
            ]),
          ),
          "",
        ]
      : []),
    "## Workbench Platform Surface",
    "",
    "- Guide: [Self-Evolution Workbench](../../guides/self-evolution-workbench.md)",
    ...(base.modules.some((m) => m.relPath === "modules/workbenches.md")
      ? ["- Server module: [`WorkbenchesModule`](../modules/workbenches.md)"]
      : []),
    ...(base.http.some((h) => h.relPath === "apis/http/workbench-routes.md")
      ? ["- HTTP API: [`WorkbenchRoutes`](../apis/http/workbench-routes.md)"]
      : []),
    ...(base.ifaces.some((i) => i.relPath === "interfaces/workbench-host.md")
      ? ["- Host contract: [`WorkbenchHost`](../interfaces/workbench-host.md)"]
      : []),
    ...(base.ifaces.some((i) => i.relPath === "interfaces/workbench-main.md")
      ? ["- Handler contract: [`WorkbenchMain`](../interfaces/workbench-main.md)"]
      : []),
    ...(base.ifaces.some((i) => i.relPath === "interfaces/workbenches.md")
      ? ["- Service contract: [`Workbenches`](../interfaces/workbenches.md)"]
      : []),
    "",
  ];
  out.set("reference/workbenches/index.md", `${wbLines.join("\n").trimEnd()}\n`);

  out.set(
    "reference/index.md",
    [
      "# PenguinHarness API Reference",
      "",
      `Generated from commit \`${base.git.sha}\` (${base.git.shortDate}) · Active plugins: **${active.length}**`,
      "",
      `- [Kernel (\`@prismshadow/penguin-core/kernel\`)](./kernel/index.md) — ${base.kernelCount} exported symbols`,
      `- [Modules](./modules/index.md) — ${allMods.length} active modules`,
      `- [Interfaces](./interfaces/index.md) — ${allIfaces.length} active interfaces`,
      `- [External APIs (HTTP & CLI)](./apis/index.md) — ${allHttp.length} HTTP route groups, ${allCli.length} CLI commands`,
      `- [Workbenches & System Apps](./workbenches/index.md) — ${allSystemApps.length} system apps, ${allSessionWorkbenches.length} session workbenches, ${allPluginWorkbenches.length + customWorkbenches.length} agent workbenches`,
      `- [Contribution Slots](./contributions.md) — ${base.slots.length} slots`,
      `- [Active Plugins](./plugins/index.md) — ${active.length} active plugins`,
      "",
    ].join("\n"),
  );

  const guideCount = nav.sections.reduce(
    (sum, s) => sum + s.pages.reduce((ps, p) => ps + 1 + (p.children?.length ?? 0), 0),
    0,
  );
  out.set(
    "index.md",
    [
      "# PenguinHarness Local Documentation (`$PENGUIN_HOME/docs`)",
      "",
      `Build: \`${meta.gitSha}\` (${meta.shortDate}) · Active plugins: **${active.length}**`,
      "",
      "## Sections",
      "",
      `- [Guides](./guides/index.md) — ${guideCount} guides`,
      `- [API Reference](./reference/index.md) — AST-generated reference for Kernel (${base.kernelCount}), Modules, Interfaces, HTTP/CLI APIs, Workbenches, and Slots`,
      `- [Workbenches & System Apps](./reference/workbenches/index.md) — ${totalWorkbenches} active entries (${allSystemApps.length} system apps, ${allSessionWorkbenches.length} session workbenches, ${allPluginWorkbenches.length + customWorkbenches.length} agent workbenches)`,
      `- [Active Plugins](./reference/plugins/index.md) — ${active.length} active plugins synchronized with this server`,
      ...(active.length > 0
        ? [
            "",
            "## Currently Active Plugins",
            "",
            ...active.map(
              (r) =>
                `- [\`${r.packageName}\`](./reference/plugins/${r.slug}/index.md)${r.description ? ` — ${r.description}` : ""}`,
            ),
          ]
        : []),
      "",
    ].join("\n"),
  );

  return out;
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
      Array.isArray(parsed.files)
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
 * active plugins' contributed `docs/` directories. Idempotent, atomic per file, symlink-safe, and
 * strictly bounded to managed files listed in `.penguin-docs-managed.json`.
 */
export async function syncHomeDocs(options: {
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
  const active =
    options.activePlugins ??
    (await collectActivePlugins({
      root: options.root,
      host: options.host,
      library: options.library,
      contributed: options.contributed,
    }));
  const customWorkbenches = await collectCustomWorkbenches(options.root);

  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        bundleHash: meta.hash,
        active: active.map((a) => ({
          p: a.packageName,
          v: a.version,
          d: a.docsDir ?? null,
          dm: a.docsDir
            ? (() => {
                try {
                  return fs.statSync(path.join(a.docsDir, "plugin-index.json")).mtimeMs;
                } catch {
                  return null;
                }
              })()
            : null,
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
  if (prev && prev.fingerprint === fingerprint && fs.existsSync(path.join(outDir, "index.md"))) {
    return {
      updated: false,
      outDir,
      fileCount: prev.files.length,
      activePlugins: active.map((a) => a.packageName),
    };
  }

  fs.mkdirSync(outDir, { recursive: true });
  const guidesNav = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "guides", "nav.json"), "utf8"),
  ) as MdGuidesNav;
  const baseIndex = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "reference", "base-index.json"), "utf8"),
  ) as MdBaseIndex;

  const sameBundle = prev?.bundleHash === meta.hash;
  const nextFiles = new Set<string>();
  const copyStatic = (rel: string, srcPath: string) => {
    nextFiles.add(rel);
    const dest = path.join(outDir, ...rel.split("/"));
    if (sameBundle && fs.existsSync(dest) && !isSymlinkSync(dest)) return;
    writeAtomicSafe(outDir, rel, fs.readFileSync(srcPath));
  };
  const writeDynamic = (rel: string, content: string) => {
    nextFiles.add(rel);
    writeAtomicSafe(outDir, rel, content);
  };

  // 1. Guides & Base API Reference
  const guidesDir = path.join(bundleDir, "guides");
  for (const file of fs
    .readdirSync(guidesDir)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    copyStatic(`guides/${file}`, path.join(guidesDir, file));
  }
  const baseDir = path.join(bundleDir, "reference", "base");
  for (const entry of fs.readdirSync(baseDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    copyStatic(`reference/${path.relative(baseDir, abs).split(path.sep).join("/")}`, abs);
  }

  // 2. Active plugins: contributed docs/ dir (from DocsModule.entries or PluginLibraryModule.docs),
  //    optional bundleDir/reference/plugins/<slug> fallback, else runtime manifest synthesis.
  const pluginIndices: MdPluginIndex[] = [];
  const bundlePluginsDir = path.join(bundleDir, "reference", "plugins");
  for (const rec of active) {
    const candidateDir =
      rec.docsDir && fs.existsSync(path.join(rec.docsDir, "plugin-index.json"))
        ? rec.docsDir
        : fs.existsSync(path.join(bundlePluginsDir, rec.slug, "plugin-index.json"))
          ? path.join(bundlePluginsDir, rec.slug)
          : null;

    if (candidateDir) {
      const pIndex = JSON.parse(
        fs.readFileSync(path.join(candidateDir, "plugin-index.json"), "utf8"),
      ) as MdPluginIndex;
      pluginIndices.push(pIndex);
      for (const entry of fs.readdirSync(candidateDir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || entry.name === "plugin-index.json") continue;
        const abs = path.join(entry.parentPath, entry.name);
        const rel = path.relative(candidateDir, abs).split(path.sep).join("/");
        const outRel = `reference/plugins/${rec.slug}/${rel}`;
        if (rel === "index.md") {
          writeDynamic(
            outRel,
            `${fs.readFileSync(abs, "utf8").trimEnd()}\n${renderActiveStatusSection(rec)}`,
          );
        } else {
          writeDynamic(outRel, fs.readFileSync(abs, "utf8"));
        }
      }
    } else {
      const synth = synthesizeExternalPluginDocs(rec);
      pluginIndices.push(synth.index);
      writeDynamic(`reference/plugins/${rec.slug}/index.md`, synth.markdown);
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
    writeDynamic(rel, content);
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

  writeAtomicSafe(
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
    if (inflight) {
      rerunRequested = true;
      return inflight;
    }
    const run = async (): Promise<DocsSyncResult> => {
      let last: DocsSyncResult;
      do {
        rerunRequested = false;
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
      } while (rerunRequested);
      return last;
    };
    inflight = run().finally(() => {
      inflight = null;
    });
    return inflight;
  };

  return { sync: () => runSerialized() };
}
