/**
 * Shared Markdown reference index schema and pure formatting helpers used across
 * `@prismshadow/penguin-docs`, `@prismshadow/penguin-library-toolchain`, and
 * `@prismshadow/penguin-library-docs`.
 */
import { createHash } from "node:crypto";

export interface MdModuleSummary {
  name: string;
  pkg: string;
  area: string;
  summary: string;
  relPath: string;
}

export interface MdIfaceSummary {
  name: string;
  pkg: string;
  area: string;
  memberCount: number;
  summary: string;
  relPath: string;
}

export interface MdHttpSummary {
  cls: string;
  pkg: string;
  prefixes: string[];
  endpointCount: number;
  summary: string;
  relPath: string;
}

export interface MdCliSummary {
  name: string;
  pkg: string;
  subcommandCount: number;
  brief: string;
  relPath: string;
}

export interface MdSlotContributorSummary {
  name: string;
  pkg: string;
  relPath: string;
  count: number;
}

export interface MdSlotSummary {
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

export interface MdSystemAppSummary {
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

export interface MdSessionWorkbenchSummary {
  kind: string;
  title: string;
  order: number;
  appCenterDirectory: boolean;
  pkg: string;
  moduleName: string;
  relPath: string;
  summary: string;
}

export interface MdWorkbenchSummary {
  name: string;
  pkg: string;
  title: string;
  version: string;
  appCenter: boolean;
  tabCount: number;
  summary: string;
  relPath: string;
}

export interface MdBaseIndex {
  version: 1;
  git: { sha: string; shortDate: string };
  kernelCount: number;
  modules: MdModuleSummary[];
  ifaces: MdIfaceSummary[];
  http: MdHttpSummary[];
  cli: MdCliSummary[];
  slots: MdSlotSummary[];
  systemApps: MdSystemAppSummary[];
  sessionWorkbenches: MdSessionWorkbenchSummary[];
}

export interface MdPluginIndex {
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

export interface MdGuidePageEntry {
  slug: string;
  title: string;
  description: string;
  children?: MdGuidePageEntry[];
}

export interface MdGuidesNav {
  version: 1;
  sections: Array<{ id: string; title: string; pages: MdGuidePageEntry[] }>;
}

export interface BundleMeta {
  version: 1;
  gitSha: string;
  shortDate: string;
  hash: string;
}

/** Dock panel kinds that also offer a Project-wide resource directory in the App Center. */
export const APP_CENTER_DOCK_KINDS: ReadonlySet<string> = new Set(["terminal", "builtin-browser"]);

const WINDOWS_RESERVED = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

function guardWindowsReserved(slug: string): string {
  return WINDOWS_RESERVED.has(slug.split(".")[0]?.toLowerCase() ?? "") ? `_${slug}` : slug;
}

/** Canonical kebab-case, Windows-safe slug matching `packages/docs/references/src/jsdoc.ts`. */
export function slugOf(text: string): string {
  const base =
    text
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "item";
  return guardWindowsReserved(base);
}

const SAFE_NPM_SEG = /^[a-z0-9][a-z0-9_-]*$/;

/**
 * Deterministic, collision-free, cross-platform directory slug for a plugin npm package name.
 *
 * - Built-in `@penguinharness/<name>` -> `<name>` (clean slug, never contains `@` or `+`)
 * - Other scoped `@<scope>/<name>` -> `@<scope>+<name>` (`@` and `+` are valid on POSIX & Windows)
 * - Unscoped `<name>` -> `npm+<name>`
 * - Non-standard specifiers -> sanitized prefix + 12-hex SHA-256 suffix
 */
export function pluginSlugOf(pkgName: string): string {
  if (pkgName.startsWith("@penguinharness/")) {
    const name = pkgName.slice("@penguinharness/".length);
    if (SAFE_NPM_SEG.test(name)) return guardWindowsReserved(name);
  } else if (pkgName.startsWith("@")) {
    const parts = pkgName.slice(1).split("/");
    if (parts.length === 2 && SAFE_NPM_SEG.test(parts[0]!) && SAFE_NPM_SEG.test(parts[1]!)) {
      return `@${parts[0]}+${parts[1]}`;
    }
  } else if (SAFE_NPM_SEG.test(pkgName)) {
    return `npm+${pkgName}`;
  }
  const clean = slugOf(pkgName.replace(/^@/, "").replaceAll("/", "-"));
  const hash = createHash("sha256").update(pkgName).digest("hex").slice(0, 12);
  return `pkg+${clean}-${hash}`;
}

export function escCell(raw: string): string {
  return raw
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

export function shortSummary(raw: string, max = 140): string {
  const clean = escCell(raw);
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function mdTable(headers: string[], rows: string[][]): string {
  if (rows.length === 0) return "";
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

/**
 * Extracts App Center System Apps (`WebAppModule.pages` with `app.order`) and Session Workbenches
 * (`DockModule.panels`) from AST-extracted module/component nodes.
 */
export function extractWebAppSurfaces(
  nodes: ReadonlyArray<{
    name: string;
    pkg: string;
    summary: string;
    relPath: string;
    contributes: Record<string, unknown>;
  }>,
): {
  systemApps: MdSystemAppSummary[];
  sessionWorkbenches: MdSessionWorkbenchSummary[];
} {
  const systemApps: MdSystemAppSummary[] = [];
  const sessionWorkbenches: MdSessionWorkbenchSummary[] = [];

  for (const n of nodes) {
    const rawPages = n.contributes["WebAppModule.pages"];
    if (Array.isArray(rawPages)) {
      for (const raw of rawPages) {
        if (!raw || typeof raw !== "object") continue;
        const p = raw as Record<string, unknown>;
        const app = p.app && typeof p.app === "object" ? (p.app as Record<string, unknown>) : null;
        const order = typeof app?.order === "number" ? app.order : Number.NaN;
        const title = typeof p.title === "string" ? p.title.trim() : "";
        const key = typeof p.key === "string" ? p.key.trim() : "";
        const routePath = typeof p.path === "string" ? p.path.trim() : "";
        if (!Number.isFinite(order) || !title || !key || p.released === false) continue;
        systemApps.push({
          key,
          title,
          path: routePath,
          order,
          admin: p.admin === true,
          pkg: n.pkg,
          moduleName: n.name,
          relPath: n.relPath,
          summary: shortSummary(n.summary),
        });
      }
    }
    const rawPanels = n.contributes["DockModule.panels"];
    if (Array.isArray(rawPanels)) {
      for (const raw of rawPanels) {
        if (!raw || typeof raw !== "object") continue;
        const d = raw as Record<string, unknown>;
        const kind = typeof d.kind === "string" ? d.kind.trim() : "";
        const title = typeof d.title === "string" ? d.title.trim() : kind;
        const order = typeof d.order === "number" ? d.order : 100;
        if (!kind) continue;
        sessionWorkbenches.push({
          kind,
          title,
          order,
          appCenterDirectory: APP_CENTER_DOCK_KINDS.has(kind),
          pkg: n.pkg,
          moduleName: n.name,
          relPath: n.relPath,
          summary: shortSummary(n.summary),
        });
      }
    }
  }

  systemApps.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  sessionWorkbenches.sort((a, b) => a.order - b.order || a.kind.localeCompare(b.kind));
  return { systemApps, sessionWorkbenches };
}

export interface ParsedWorkbenchManifest {
  title: string;
  version: string;
  appCenter: boolean;
  tabs: Array<{ id: string; key: string; title: string; renderer: string }>;
  modules: Array<{ name: string; requires: string[]; provides: string[]; contributes: string[] }>;
}

/** Shared parser for a workbench folder's `package.json` (`penguin` block, tabs, modules, App Center visibility). */
export function parseWorkbenchPackageJson(
  raw: unknown,
  fallbackName: string,
): ParsedWorkbenchManifest {
  const isRec = (v: unknown): v is Record<string, unknown> =>
    Boolean(v && typeof v === "object" && !Array.isArray(v));
  const pkg = isRec(raw) ? raw : {};
  const penguin = isRec(pkg.penguin) ? pkg.penguin : null;
  const version =
    typeof penguin?.version === "string"
      ? penguin.version
      : typeof pkg.version === "string"
        ? pkg.version
        : "";

  const tabs: ParsedWorkbenchManifest["tabs"] = [];
  const modules: ParsedWorkbenchManifest["modules"] = [];
  for (const m of Array.isArray(penguin?.modules) ? penguin.modules : []) {
    if (!isRec(m)) continue;
    const requires = isRec(m.requires)
      ? Object.entries(m.requires).map(([k, v]) =>
          isRec(v) && typeof v.iface === "string" ? `${k}: ${v.iface}` : k,
        )
      : [];
    const provides = isRec(m.provides)
      ? Object.entries(m.provides).map(([k, v]) => (typeof v === "string" ? `${k}: ${v}` : k))
      : [];
    const contribObj = isRec(m.contributes) ? m.contributes : {};
    modules.push({
      name: typeof m.name === "string" ? m.name : "Workbench",
      requires,
      provides,
      contributes: Object.keys(contribObj),
    });
    for (const t of Array.isArray(contribObj["WebModule.sessionTabs"])
      ? contribObj["WebModule.sessionTabs"]
      : []) {
      if (!isRec(t)) continue;
      const rendererObj = isRec(t.renderer) ? t.renderer : {};
      const iframeSrc =
        isRec(rendererObj.iframe) && typeof rendererObj.iframe.src === "string"
          ? `iframe: ${rendererObj.iframe.src}`
          : Object.keys(rendererObj).join(", ") || "—";
      tabs.push({
        id: typeof t.id === "string" ? t.id : "",
        key: typeof t.key === "string" ? t.key : "",
        title: typeof t.title === "string" ? t.title : fallbackName,
        renderer: iframeSrc,
      });
    }
  }

  const rawAppCenter = penguin?.appCenter;
  const ac = isRec(rawAppCenter) ? rawAppCenter : null;
  const acValid =
    rawAppCenter === undefined ||
    (ac !== null &&
      (ac.show === undefined || typeof ac.show === "boolean") &&
      (ac.title === undefined || typeof ac.title === "string") &&
      (ac.titleZh === undefined || typeof ac.titleZh === "string") &&
      (ac.tab === undefined || (typeof ac.tab === "string" && tabs.some((t) => t.key === ac.tab))));

  return {
    title: (typeof ac?.title === "string" && ac.title.trim()) || tabs[0]?.title || fallbackName,
    version,
    appCenter: penguin !== null && acValid && ac?.show !== false,
    tabs,
    modules,
  };
}
