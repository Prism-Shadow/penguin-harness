/**
 * Hot-updates `$PENGUIN_HOME/docs` to reflect the running build's guides, base API reference,
 * and currently active plugins (both loaded server module plugins from `PluginHost` and
 * Agent-installed Skill / Hook / Workbench / MCP plugins).
 *
 * Platform layer — never modifies `packages/hmr`. Runs on every platform boot / re-assembly
 * (cold start, hot push, module plugin enable/disable/upgrade) and whenever an Agent or server
 * plugin install/uninstall completes.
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
} from "@prismshadow/penguin-core";
import type { InstalledMcpServer, LibraryPlugin } from "@prismshadow/penguin-core";
import { Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { IfaceTable, ModuleDef } from "@prismshadow/penguin-core/kernel";
import { pluginHostFrom } from "@prismshadow/penguin-library-plugin/host";
import type { LoadedPlugin, PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import type { Config, Hmr, Log } from "../hmr/capabilities.js";
import { serverPackageDir } from "../plugin/library-host.js";

const DOCS_BUNDLE_NAME = "docs-bundle";
const MANAGED_MARKER = ".penguin-docs-managed.json";

/** Public interface for triggering a `$PENGUIN_HOME/docs` hot-update after plugin mutations. */
@Interface()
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

interface MdModuleSummary {
  name: string;
  slug: string;
  pkg: string;
  area: string;
  file: string;
  line: number;
  summary: string;
  relPath: string;
  childCount: number;
  provides: string[];
}

interface MdIfaceSummary {
  name: string;
  slug: string;
  pkg: string;
  area: string;
  file: string;
  line: number;
  summary: string;
  relPath: string;
  memberCount: number;
}

interface MdHttpSummary {
  cls: string;
  slug: string;
  pkg: string;
  file: string;
  line: number;
  summary: string;
  relPath: string;
  prefixes: string[];
  endpointCount: number;
}

interface MdCliSummary {
  name: string;
  slug: string;
  pkg: string;
  file: string;
  line: number;
  brief: string;
  relPath: string;
  subcommandCount: number;
}

interface MdSlotContributorSummary {
  name: string;
  kind: "module" | "component";
  pkg: string;
  relPath: string;
  count: number;
  file: string;
  line: number;
}

interface MdSlotSummary {
  key: string;
  host: string;
  pkg: string;
  area: string;
  file: string;
  line: number;
  data: string;
  code: string | null;
  summary: string;
  contributors: MdSlotContributorSummary[];
}

interface MdBaseIndex {
  version: 1;
  git: { sha: string; date: string; shortDate: string; subject: string };
  kernelCount: number;
  modules: MdModuleSummary[];
  ifaces: MdIfaceSummary[];
  http: MdHttpSummary[];
  cli: MdCliSummary[];
  slotContribs: Record<string, MdSlotContributorSummary[]>;
  slots: MdSlotSummary[];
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
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}

interface MdGuidePageEntry {
  slug: string;
  titleEn: string;
  titleZh: string;
  descriptionEn: string;
  descriptionZh: string;
  children?: MdGuidePageEntry[];
}

interface MdGuidesNav {
  version: 1;
  sections: Array<{
    id: string;
    titleEn: string;
    titleZh: string;
    pages: MdGuidePageEntry[];
  }>;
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
  loaded?: LoadedPlugin;
  library?: LibraryPlugin;
}

const WINDOWS_RESERVED = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  "com1",
  "com2",
  "com3",
  "com4",
  "com5",
  "com6",
  "com7",
  "com8",
  "com9",
  "lpt1",
  "lpt2",
  "lpt3",
  "lpt4",
  "lpt5",
  "lpt6",
  "lpt7",
  "lpt8",
  "lpt9",
]);

function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function pluginSlugOf(pkgName: string): string {
  const stripped = pkgName.startsWith("@penguinharness/")
    ? pkgName.slice("@penguinharness/".length)
    : pkgName.replace(/^@/, "").replaceAll("/", "-");
  let slug = slugOf(stripped) || "plugin";
  const stem = slug.split(".")[0]?.toLowerCase() ?? "";
  if (WINDOWS_RESERVED.has(stem)) slug = `_${slug}`;
  return slug;
}

function escapeMdCell(raw: string): string {
  return raw
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function isSafeRel(rel: string): boolean {
  if (!rel || path.isAbsolute(rel)) return false;
  const parts = rel.split("/");
  return parts.every((seg) => seg !== "" && seg !== "." && seg !== ".." && !seg.includes("\\"));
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
      // ignore cleanup error
    }
    throw err;
  }
}

/** Locate the pre-generated `docs-bundle/` directory shipped beside the server or hot push assets. */
export function resolveDocsBundleDir(assetsDir?: string | null): string | null {
  const candidates: string[] = [];
  if (assetsDir) {
    candidates.push(path.join(assetsDir, DOCS_BUNDLE_NAME));
    candidates.push(path.join(assetsDir, ".unpacked", DOCS_BUNDLE_NAME));
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  candidates.push(path.join(here, DOCS_BUNDLE_NAME));
  candidates.push(path.join(here, "..", DOCS_BUNDLE_NAME));
  try {
    const pkgDir = serverPackageDir();
    if (pkgDir) {
      candidates.push(path.join(pkgDir, "dist", DOCS_BUNDLE_NAME));
      candidates.push(path.join(pkgDir, "..", "docs", "references", "dist", DOCS_BUNDLE_NAME));
    }
  } catch {
    // ignore if serverPackageDir cannot resolve
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "bundle-meta.json"))) return dir;
  }
  return null;
}

function packageDirAbove(file: string): string | null {
  for (let dir = path.dirname(file); ;) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readPackageMeta(dir: string | null): {
  name?: string;
  version?: string;
  description?: string;
} {
  if (!dir) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as {
      name?: unknown;
      version?: unknown;
      description?: unknown;
    };
    return {
      ...(typeof raw.name === "string" ? { name: raw.name } : {}),
      ...(typeof raw.version === "string" ? { version: raw.version } : {}),
      ...(typeof raw.description === "string" ? { description: raw.description } : {}),
    };
  } catch {
    return {};
  }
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
}): Promise<ActivePluginRecord[]> {
  const { root, host, library } = options;
  const byPkg = new Map<string, ActivePluginRecord>();

  const libPlugins = library ? library.list() : [];
  const libByName = new Map<string, LibraryPlugin>();
  const libByPkg = new Map<string, LibraryPlugin>();
  const libBySkill = new Map<string, LibraryPlugin[]>();
  for (const lp of libPlugins) {
    libByName.set(lp.name, lp);
    libByPkg.set(lp.packageName, lp);
    for (const sk of lp.skills ?? []) {
      const list = libBySkill.get(sk.name);
      if (list) list.push(lp);
      else libBySkill.set(sk.name, [lp]);
    }
  }

  const ensureRecord = (
    pkgName: string,
    lp?: LibraryPlugin,
    loaded?: LoadedPlugin,
  ): ActivePluginRecord => {
    let rec = byPkg.get(pkgName);
    if (!rec) {
      const pkgDir = loaded?.file ? packageDirAbove(loaded.file) : null;
      const pkgMeta = readPackageMeta(pkgDir);
      const shortName =
        lp?.name ?? (pkgName.includes("/") ? pkgName.slice(pkgName.indexOf("/") + 1) : pkgName);
      rec = {
        packageName: pkgName,
        slug: pluginSlugOf(pkgName),
        name: shortName,
        version: lp?.version || pkgMeta.version || "",
        ...(lp?.title ? { title: lp.title } : {}),
        description: lp?.description || pkgMeta.description || "",
        serverModules: false,
        skills: [],
        hooks: false,
        workbenches: [],
        mcpServers: [],
        agents: [],
        ...(loaded ? { loaded } : {}),
        ...(lp ? { library: lp } : {}),
      };
      byPkg.set(pkgName, rec);
    } else {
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

  // 1. Server module plugins active in PluginHost
  if (host) {
    const disabledSet = new Set<string>();
    if (typeof host.unsatisfied === "function") {
      for (const [spec, info] of host.unsatisfied()) {
        if (info.disabled) disabledSet.add(spec);
      }
    }
    for (const [spec, loaded] of host.entries()) {
      if (disabledSet.has(spec)) continue;
      const lp = libByPkg.get(spec) ?? libByName.get(spec);
      const pkgName = lp?.packageName ?? spec;
      const rec = ensureRecord(pkgName, lp, loaded);
      rec.serverModules = true;
    }
  }

  // 2. Agent-installed Skill / Hook / Workbench / MCP plugins across all Projects & Agents
  const pRoot = projectsDir(root);
  if (fs.existsSync(pRoot)) {
    const projectEntries = await fsp.readdir(pRoot, { withFileTypes: true }).catch(() => []);
    for (const pEnt of projectEntries) {
      if (!pEnt.isDirectory()) continue;
      const projectId = pEnt.name;
      const aRoot = agentsDir(root, projectId);
      const agentEntries = await fsp.readdir(aRoot, { withFileTypes: true }).catch(() => []);
      for (const aEnt of agentEntries) {
        if (!aEnt.isDirectory()) continue;
        const agentId = aEnt.name;
        const agentRef = `${projectId}/${agentId}`;

        const [skills, hooks, mcpServers, workbenches] = await Promise.all([
          listInstalledSkills(root, projectId, agentId).catch(() => []),
          listInstalledHooks(root, projectId, agentId).catch(() => []),
          listInstalledMcpServers(root, projectId, agentId).catch((): InstalledMcpServer[] => []),
          listInstalledWorkbenches(root, projectId, agentId).catch(() => []),
        ]);

        const markAgent = (rec: ActivePluginRecord) => {
          if (!rec.agents.includes(agentRef)) rec.agents.push(agentRef);
        };
        const pushUnique = (arr: string[], val: string) => {
          if (!arr.includes(val)) arr.push(val);
        };

        for (const wb of workbenches) {
          if (!wb.plugin) continue;
          const lp = libByName.get(wb.plugin) ?? libByPkg.get(wb.plugin);
          const pkgName = lp?.packageName ?? wb.plugin;
          const rec = ensureRecord(pkgName, lp);
          pushUnique(rec.workbenches, wb.name);
          markAgent(rec);
        }

        for (const srv of mcpServers) {
          const pluginName = srv.entry.plugin;
          if (!pluginName) continue;
          const lp = libByName.get(pluginName) ?? libByPkg.get(pluginName);
          const pkgName = lp?.packageName ?? pluginName;
          const rec = ensureRecord(pkgName, lp);
          pushUnique(rec.mcpServers, srv.entry.name);
          markAgent(rec);
        }

        for (const hook of hooks) {
          const lp = libByName.get(hook.name) ?? libByPkg.get(hook.name);
          if (!lp) continue;
          const rec = ensureRecord(lp.packageName, lp);
          rec.hooks = true;
          markAgent(rec);
        }

        for (const sk of skills) {
          const owners = libBySkill.get(sk.name);
          if (!owners) continue;
          for (const lp of owners) {
            const rec = ensureRecord(lp.packageName, lp);
            pushUnique(rec.skills, sk.name);
            markAgent(rec);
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
  const lines: string[] = ["", "## Active Runtime Status", ""];
  const surfaces: string[] = [];
  if (rec.serverModules) surfaces.push("server modules");
  if (rec.skills.length > 0) surfaces.push(`skills (${rec.skills.join(", ")})`);
  if (rec.hooks) surfaces.push("hooks");
  if (rec.workbenches.length > 0) surfaces.push(`workbenches (${rec.workbenches.join(", ")})`);
  if (rec.mcpServers.length > 0) surfaces.push(`MCP servers (${rec.mcpServers.join(", ")})`);
  if (rec.version) lines.push(`- **Version:** \`${rec.version}\``);
  lines.push(`- **Active surfaces:** ${surfaces.join(" · ") || "loaded"}`);
  if (rec.agents.length > 0) {
    lines.push(`- **Installed on agents:** ${rec.agents.map((a) => `\`${a}\``).join(", ")}`);
  }
  lines.push("");
  return lines.join("\n");
}

function collectRuntimeModules(defs: readonly ModuleDef[]): ModuleDef[] {
  const out: ModuleDef[] = [];
  const walk = (def: ModuleDef) => {
    out.push(def);
    for (const ch of def.children ?? []) walk(ch);
  };
  for (const d of defs) walk(d);
  return out;
}

/** Synthesize Markdown reference & index for an active external/third-party plugin not pre-built into `docs-bundle`. */
function synthesizeExternalPluginDocs(rec: ActivePluginRecord): {
  index: MdPluginIndex;
  markdown: string;
} {
  const lines: string[] = [];
  lines.push(`# Plugin: \`${rec.packageName}\``, "");
  const metaParts: string[] = [];
  if (rec.title) metaParts.push(`**Title:** ${rec.title}`);
  if (rec.version) metaParts.push(`**Version:** \`${rec.version}\``);
  if (rec.library?.category) metaParts.push(`**Category:** \`${rec.library.category}\``);
  if (metaParts.length > 0) lines.push(metaParts.join(" · "), "");
  if (rec.description) lines.push(rec.description, "");

  const modules: MdModuleSummary[] = [];
  const ifaces: MdIfaceSummary[] = [];
  const http: MdHttpSummary[] = [];
  const cli: MdCliSummary[] = [];
  const slotContribs: Record<string, MdSlotContributorSummary[]> = {};

  const runtimeDefs = rec.loaded
    ? collectRuntimeModules([...rec.loaded.modules, ...rec.loaded.replaces])
    : [];

  if (runtimeDefs.length > 0) {
    lines.push("## Runtime Modules", "");
    lines.push("| Module | Provides | Requires | Contributes |");
    lines.push("| --- | --- | --- | --- |");
    for (const def of runtimeDefs) {
      const m = def.manifest;
      const provides = Object.keys(m.provides ?? {});
      const requires = Object.keys(m.requires ?? {});
      const slots = Object.keys(m.contributes ?? {});
      lines.push(
        `| \`${escapeMdCell(m.name)}\` | ${provides.map((p) => `\`${p}\``).join(", ") || "—"} | ${requires.map((r) => `\`${r}\``).join(", ") || "—"} | ${slots.map((s) => `\`${s}\``).join(", ") || "—"} |`,
      );
      modules.push({
        name: m.name,
        slug: slugOf(m.name),
        pkg: rec.packageName,
        area: "plugin",
        file: rec.loaded?.file ? path.basename(rec.loaded.file) : "runtime",
        line: 1,
        summary: rec.description,
        relPath: `plugins/${rec.slug}/index.md`,
        childCount: def.children?.length ?? 0,
        provides,
      });
      for (const [slotKey, entries] of Object.entries(m.contributes ?? {})) {
        const list = Array.isArray(entries) ? entries : [];
        (slotContribs[slotKey] ??= []).push({
          name: m.name,
          kind: "module",
          pkg: rec.packageName,
          relPath: `plugins/${rec.slug}/index.md`,
          count: list.length,
          file: "runtime",
          line: 1,
        });
        if (slotKey === "HttpModule.routes" && list.length > 0) {
          http.push({
            cls: m.name,
            slug: slugOf(m.name),
            pkg: rec.packageName,
            file: "runtime",
            line: 1,
            summary: rec.description,
            relPath: `plugins/${rec.slug}/index.md`,
            prefixes: list.map((e) => String((e as Record<string, unknown>)?.prefix ?? "/")),
            endpointCount: 0,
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
            const cmdName = String(e.key ?? e.name ?? m.name);
            const sum = e.summary as { en?: string } | string | undefined;
            const brief = typeof sum === "string" ? sum : (sum?.en ?? rec.description);
            cli.push({
              name: cmdName,
              slug: slugOf(cmdName),
              pkg: rec.packageName,
              file: "runtime",
              line: 1,
              brief,
              relPath: `plugins/${rec.slug}/index.md`,
              subcommandCount: 0,
            });
          }
        }
      }
    }
    lines.push("");
  }

  // Own interfaces from loaded plugin's ifaces.json
  const table: IfaceTable | undefined = rec.loaded?.ifaces;
  if (table?.ifaces) {
    const ownIfaces = Object.entries(table.ifaces).filter(([k]) =>
      k.startsWith(`${rec.packageName}#`),
    );
    if (ownIfaces.length > 0) {
      lines.push("## Interfaces (`ifaces.json`)", "");
      lines.push("| Interface | Methods | Fields |");
      lines.push("| --- | --- | --- |");
      for (const [, decl] of ownIfaces) {
        const methods = Object.keys(decl.methods ?? {});
        const fields = Object.keys(decl.fields ?? {});
        lines.push(
          `| \`${escapeMdCell(decl.name)}\` | ${methods.map((m) => `\`${m}()\``).join(", ") || "—"} | ${fields.map((f) => `\`${f}\``).join(", ") || "—"} |`,
        );
        ifaces.push({
          name: decl.name,
          slug: slugOf(decl.name),
          pkg: rec.packageName,
          area: "plugin",
          file: "ifaces.json",
          line: 1,
          summary: "",
          relPath: `plugins/${rec.slug}/index.md`,
          memberCount: methods.length + fields.length,
        });
      }
      lines.push("");
    }
  }

  // Library contributions (Skills / Hooks / Workbenches / MCP)
  if (rec.library) {
    if (rec.library.skills && rec.library.skills.length > 0) {
      lines.push("## Skills", "");
      for (const sk of rec.library.skills) {
        lines.push(`- \`${sk.name}\`${sk.description ? ` — ${sk.description}` : ""}`);
      }
      lines.push("");
    }
    if (rec.library.workbenches && rec.library.workbenches.length > 0) {
      lines.push("## Workbenches", "");
      for (const wb of rec.library.workbenches) {
        lines.push(`- \`${wb.name}\`${wb.version ? ` (v${wb.version})` : ""}`);
      }
      lines.push("");
    }
    if (rec.library.mcpServers && rec.library.mcpServers.length > 0) {
      lines.push("## MCP Servers", "");
      for (const srv of rec.library.mcpServers) {
        lines.push(`- \`${srv.name}\``);
      }
      lines.push("");
    }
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

function renderGuidesIndex(nav: MdGuidesNav): string {
  const lines = ["# PenguinHarness Guides", ""];
  for (const sec of nav.sections) {
    lines.push(`## ${sec.titleEn} / ${sec.titleZh}`, "");
    lines.push("| Page | English | 中文 | Description |");
    lines.push("| --- | --- | --- | --- |");
    const pushPage = (p: MdGuidePageEntry, indent: string) => {
      lines.push(
        `| ${indent}${escapeMdCell(p.titleEn)} | [en](./${p.slug}.en.md) | [zh](./${p.slug}.zh.md) | ${escapeMdCell(p.descriptionEn)} |`,
      );
      for (const ch of p.children ?? []) pushPage(ch, "↳ ");
    };
    for (const p of sec.pages) pushPage(p, "");
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderModulesIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const all = [...base.modules, ...plugins.flatMap((p) => p.modules)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const lines = ["# Modules Reference", "", `Total active modules: **${all.length}**`, ""];
  lines.push("| Module | Area | Package | Summary |");
  lines.push("| --- | --- | --- | --- |");
  for (const m of all) {
    lines.push(
      `| [\`${escapeMdCell(m.name)}\`](../${m.relPath}) | \`${m.area}\` | \`${escapeMdCell(m.pkg)}\` | ${escapeMdCell(m.summary)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderInterfacesIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const all = [...base.ifaces, ...plugins.flatMap((p) => p.ifaces)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const lines = ["# Interfaces Reference", "", `Total active interfaces: **${all.length}**`, ""];
  lines.push("| Interface | Area | Package | Members | Summary |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const it of all) {
    lines.push(
      `| [\`${escapeMdCell(it.name)}\`](../${it.relPath}) | \`${it.area}\` | \`${escapeMdCell(it.pkg)}\` | ${it.memberCount} | ${escapeMdCell(it.summary)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderApisIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const http = [...base.http, ...plugins.flatMap((p) => p.http)].sort((a, b) =>
    a.cls.localeCompare(b.cls),
  );
  const cli = [...base.cli, ...plugins.flatMap((p) => p.cli)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const lines = [
    "# External APIs Reference (HTTP & CLI)",
    "",
    `HTTP route groups: **${http.length}** · CLI commands: **${cli.length}**`,
    "",
    "## HTTP Route Groups",
    "",
    "| Route Group | Package | Prefixes | Endpoints | Summary |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const h of http) {
    const prefixes = h.prefixes.map((p) => `\`${p}\``).join(", ") || "—";
    lines.push(
      `| [\`${escapeMdCell(h.cls)}\`](../${h.relPath}) | \`${escapeMdCell(h.pkg)}\` | ${escapeMdCell(prefixes)} | ${h.endpointCount} | ${escapeMdCell(h.summary)} |`,
    );
  }
  lines.push(
    "",
    "## CLI Commands",
    "",
    "| Command | Package | Subcommands | Summary |",
    "| --- | --- | --- | --- |",
  );
  for (const c of cli) {
    lines.push(
      `| [\`penguin ${escapeMdCell(c.name)}\`](../${c.relPath}) | \`${escapeMdCell(c.pkg)}\` | ${c.subcommandCount} | ${escapeMdCell(c.brief)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderContributionsIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const lines = ["# Contribution Slots", "", `Total slots: **${base.slots.length}**`, ""];
  for (const slot of base.slots) {
    const pluginContribs = plugins.flatMap((p) => p.slotContribs[slot.key] ?? []);
    const allContribs = [...slot.contributors, ...pluginContribs];
    lines.push(`<a id="${slugOf(slot.key)}"></a>`, `## \`${slot.key}\``, "");
    lines.push(
      `**Host:** \`${slot.host}\` · **Package:** \`${slot.pkg}\` · **Source:** \`${slot.file}:${slot.line}\``,
      "",
    );
    if (slot.summary) lines.push(slot.summary, "");
    lines.push(`- **Data type:** \`${slot.data}\``);
    if (slot.code) lines.push(`- **Bound code type:** \`${slot.code}\``);
    if (allContribs.length > 0) {
      lines.push(
        `- **Active contributors (${allContribs.length}):** ${allContribs
          .map((c) => (c.relPath ? `[\`${c.name}\`](./${c.relPath})` : `\`${c.name}\``))
          .join(", ")}`,
      );
    } else {
      lines.push("- **Active contributors:** none");
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderPluginsIndex(active: readonly ActivePluginRecord[]): string {
  const lines = ["# Active Plugins", "", `Active plugins: **${active.length}**`, ""];
  if (active.length === 0) {
    lines.push("_No plugins are currently active._", "");
    return `${lines.join("\n").trimEnd()}\n`;
  }
  lines.push("| Plugin | Version | Surfaces | Agents | Summary |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const rec of active) {
    const surfaces: string[] = [];
    if (rec.serverModules) surfaces.push("server");
    if (rec.skills.length > 0) surfaces.push(`skills(${rec.skills.length})`);
    if (rec.hooks) surfaces.push("hooks");
    if (rec.workbenches.length > 0) surfaces.push(`workbenches(${rec.workbenches.length})`);
    if (rec.mcpServers.length > 0) surfaces.push(`mcp(${rec.mcpServers.length})`);
    lines.push(
      `| [\`${escapeMdCell(rec.packageName)}\`](./${rec.slug}/index.md) | ${rec.version ? `\`${escapeMdCell(rec.version)}\`` : "—"} | ${escapeMdCell(surfaces.join(", ") || "loaded")} | ${rec.agents.length} | ${escapeMdCell(rec.description)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderReferenceIndex(
  base: MdBaseIndex,
  plugins: readonly MdPluginIndex[],
  activeCount: number,
): string {
  const modCount = base.modules.length + plugins.reduce((n, p) => n + p.modules.length, 0);
  const ifaceCount = base.ifaces.length + plugins.reduce((n, p) => n + p.ifaces.length, 0);
  const httpCount = base.http.length + plugins.reduce((n, p) => n + p.http.length, 0);
  const cliCount = base.cli.length + plugins.reduce((n, p) => n + p.cli.length, 0);
  return [
    "# PenguinHarness API Reference",
    "",
    `Generated from commit \`${base.git.sha}\` (${base.git.shortDate}) · Active plugins: **${activeCount}**`,
    "",
    `- [Kernel (\`@prismshadow/penguin-core/kernel\`)](./kernel/index.md) — ${base.kernelCount} exported symbols`,
    `- [Modules](./modules/index.md) — ${modCount} active modules`,
    `- [Interfaces](./interfaces/index.md) — ${ifaceCount} active interfaces`,
    `- [External APIs (HTTP & CLI)](./apis/index.md) — ${httpCount} HTTP route groups, ${cliCount} CLI commands`,
    `- [Contribution Slots](./contributions.md) — ${base.slots.length} slots`,
    `- [Active Plugins](./plugins/index.md) — ${activeCount} active plugins`,
    "",
  ].join("\n");
}

function renderRootIndex(
  nav: MdGuidesNav,
  base: MdBaseIndex,
  active: readonly ActivePluginRecord[],
  meta: BundleMeta,
): string {
  const guideCount = nav.sections.reduce(
    (sum, s) => sum + s.pages.reduce((ps, p) => ps + 1 + (p.children?.length ?? 0), 0),
    0,
  );
  const lines = [
    "# PenguinHarness Local Documentation (`$PENGUIN_HOME/docs`)",
    "",
    `Build: \`${meta.gitSha}\` (${meta.shortDate}) · Active plugins: **${active.length}**`,
    "",
    "## Sections",
    "",
    `- [Guides](./guides/index.md) — ${guideCount} bilingual guides (user, design, and configuration docs)`,
    `- [API Reference](./reference/index.md) — AST-generated reference for Kernel (${base.kernelCount}), Modules, Interfaces, HTTP/CLI APIs, and Contribution Slots`,
    `- [Active Plugins](./reference/plugins/index.md) — ${active.length} active plugins synchronized with this server`,
    "",
  ];
  if (active.length > 0) {
    lines.push("## Currently Active Plugins", "");
    for (const rec of active) {
      lines.push(
        `- [\`${rec.packageName}\`](./reference/plugins/${rec.slug}/index.md)${rec.description ? ` — ${rec.description}` : ""}`,
      );
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function readPreviousMarker(outDir: string): ManagedMarker | null {
  const markerPath = path.join(outDir, MANAGED_MARKER);
  if (!fs.existsSync(markerPath) || isSymlinkSync(markerPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(markerPath, "utf8")) as Partial<ManagedMarker>;
    if (
      parsed.version === 1 &&
      typeof parsed.fingerprint === "string" &&
      typeof parsed.bundleHash === "string" &&
      Array.isArray(parsed.files)
    ) {
      return parsed as ManagedMarker;
    }
  } catch {
    // treat corrupt marker as stale
  }
  return null;
}

function pruneEmptyDirs(rootDir: string, relFile: string): void {
  let dir = path.dirname(path.join(rootDir, ...relFile.split("/")));
  const canonicalRoot = path.resolve(rootDir);
  while (dir !== canonicalRoot && dir.startsWith(canonicalRoot + path.sep)) {
    if (isSymlinkSync(dir)) break;
    try {
      const entries = fs.readdirSync(dir);
      if (entries.length > 0) break;
      fs.rmdirSync(dir);
    } catch {
      break;
    }
    dir = path.dirname(dir);
  }
}

/**
 * Synchronizes `<root>/docs` (`$PENGUIN_HOME/docs`) from `docs-bundle/` + the currently active
 * plugins. Idempotent (short-circuits on matching SHA-256 fingerprint), atomic per file, and
 * strictly bounded to managed files listed in `.penguin-docs-managed.json`.
 */
export async function syncHomeDocs(options: {
  root: string;
  bundleDir?: string | null;
  assetsDir?: string | null;
  host?: PluginHost | null;
  library?: Pick<PluginLibrary, "list"> | null;
  activePlugins?: ActivePluginRecord[];
}): Promise<DocsSyncResult> {
  const outDir = path.join(options.root, "docs");
  const bundleDir = options.bundleDir ?? resolveDocsBundleDir(options.assetsDir);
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
    }));

  const fpInput = JSON.stringify({
    bundleHash: meta.hash,
    active: active.map((a) => ({
      packageName: a.packageName,
      version: a.version,
      serverModules: a.serverModules,
      skills: a.skills,
      hooks: a.hooks,
      workbenches: a.workbenches,
      mcpServers: a.mcpServers,
      agents: a.agents,
      stamp: a.loaded?.stamp ?? null,
    })),
  });
  const fingerprint = createHash("sha256").update(fpInput).digest("hex").slice(0, 24);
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
  const copyStaticIfNeeded = (rel: string, srcPath: string): void => {
    nextFiles.add(rel);
    const dest = path.join(outDir, ...rel.split("/"));
    if (sameBundle && fs.existsSync(dest) && !isSymlinkSync(dest)) return;
    writeAtomicSafe(outDir, rel, fs.readFileSync(srcPath));
  };
  const writeDynamic = (rel: string, content: string): void => {
    nextFiles.add(rel);
    writeAtomicSafe(outDir, rel, content);
  };

  // 1. Guides
  const guidesDir = path.join(bundleDir, "guides");
  for (const file of fs
    .readdirSync(guidesDir)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    copyStaticIfNeeded(`guides/${file}`, path.join(guidesDir, file));
  }

  // 2. Base API Reference
  const baseDir = path.join(bundleDir, "reference", "base");
  for (const entry of fs.readdirSync(baseDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    const rel = path.relative(baseDir, abs).split(path.sep).join("/");
    copyStaticIfNeeded(`reference/${rel}`, abs);
  }

  // 3. Active plugins (pre-generated AST bundle or runtime-synthesized fallback)
  const pluginIndices: MdPluginIndex[] = [];
  const bundlePluginsDir = path.join(bundleDir, "reference", "plugins");
  for (const rec of active) {
    const prebuiltDir = path.join(bundlePluginsDir, rec.slug);
    const prebuiltIndex = path.join(prebuiltDir, "plugin-index.json");
    if (fs.existsSync(prebuiltIndex)) {
      const pIndex = JSON.parse(fs.readFileSync(prebuiltIndex, "utf8")) as MdPluginIndex;
      pluginIndices.push(pIndex);
      for (const entry of fs.readdirSync(prebuiltDir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || entry.name === "plugin-index.json") continue;
        const abs = path.join(entry.parentPath, entry.name);
        const rel = path.relative(prebuiltDir, abs).split(path.sep).join("/");
        const outRel = `reference/plugins/${rec.slug}/${rel}`;
        if (rel === "index.md") {
          const baseOverview = fs.readFileSync(abs, "utf8").trimEnd();
          writeDynamic(outRel, `${baseOverview}\n${renderActiveStatusSection(rec)}`);
        } else {
          copyStaticIfNeeded(outRel, abs);
        }
      }
    } else {
      const synth = synthesizeExternalPluginDocs(rec);
      pluginIndices.push(synth.index);
      writeDynamic(`reference/plugins/${rec.slug}/index.md`, synth.markdown);
    }
  }

  // 4. Dynamic indexes (reflecting base + active plugins)
  writeDynamic("guides/index.md", renderGuidesIndex(guidesNav));
  writeDynamic("reference/modules/index.md", renderModulesIndex(baseIndex, pluginIndices));
  writeDynamic("reference/interfaces/index.md", renderInterfacesIndex(baseIndex, pluginIndices));
  writeDynamic("reference/apis/index.md", renderApisIndex(baseIndex, pluginIndices));
  writeDynamic("reference/contributions.md", renderContributionsIndex(baseIndex, pluginIndices));
  writeDynamic("reference/plugins/index.md", renderPluginsIndex(active));
  writeDynamic("reference/index.md", renderReferenceIndex(baseIndex, pluginIndices, active.length));
  writeDynamic("index.md", renderRootIndex(guidesNav, baseIndex, active, meta));

  // 5. Prune stale managed files (e.g. deactivated plugins) without ever touching unmanaged files
  if (prev) {
    for (const oldRel of prev.files) {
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
  }

  const marker: ManagedMarker = {
    version: 1,
    fingerprint,
    bundleHash: meta.hash,
    activePlugins: active.map((a) => a.packageName),
    files: [...nextFiles].sort(),
  };
  writeAtomicSafe(outDir, MANAGED_MARKER, `${JSON.stringify(marker, null, 2)}\n`);

  return {
    updated: true,
    outDir,
    fileCount: nextFiles.size,
    activePlugins: active.map((a) => a.packageName),
  };
}

/** Platform module providing serialized, hot-updating `$PENGUIN_HOME/docs` sync. */
@Module({ name: "DocsSyncService" })
export class DocsSyncService {
  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly log!: Log;
  @Provide() docsSync!: DocsSync;

  private inflight: Promise<DocsSyncResult> | null = null;
  private rerunRequested = false;

  setup(): void {
    this.docsSync = {
      sync: () => this.runSerialized(),
    };
  }

  private async runSerialized(): Promise<DocsSyncResult> {
    if (this.inflight) {
      this.rerunRequested = true;
      return this.inflight;
    }
    const run = async (): Promise<DocsSyncResult> => {
      let last: DocsSyncResult;
      do {
        this.rerunRequested = false;
        const host = pluginHostFrom(this.hmr.resources);
        last = await syncHomeDocs({
          root: this.config.root,
          assetsDir: this.hmr.assetsDir(),
          host,
          library: this.library,
        });
        if (last.updated) {
          this.log.line(
            `[docs] updated ${last.outDir} (${last.fileCount} files, ${last.activePlugins.length} active plugins)`,
          );
        }
      } while (this.rerunRequested);
      return last;
    };
    this.inflight = run().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }
}
