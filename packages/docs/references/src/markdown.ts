import type {
  AreaKind,
  CliCommandRecord,
  ComponentRecord,
  ExtractedData,
  HttpContribRecord,
  IfaceRecord,
  KernelExport,
  MemberItem,
  ModuleRecord,
  NodeBase,
  ParsedDoc,
} from "./types.js";
import { slugOf } from "./jsdoc.js";
import { mergeHonoPath } from "./render/pages.js";

/** Summary record persisted in `base-index.json` / `plugin-index.json` for fast runtime index generation. */
export interface MdModuleSummary {
  name: string;
  slug: string;
  pkg: string;
  area: AreaKind;
  file: string;
  line: number;
  summary: string;
  relPath: string;
  childCount: number;
  provides: string[];
}

export interface MdIfaceSummary {
  name: string;
  slug: string;
  pkg: string;
  area: AreaKind;
  file: string;
  line: number;
  summary: string;
  relPath: string;
  memberCount: number;
}

export interface MdHttpSummary {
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

export interface MdCliSummary {
  name: string;
  slug: string;
  pkg: string;
  file: string;
  line: number;
  brief: string;
  relPath: string;
  subcommandCount: number;
}

export interface MdSlotContributorSummary {
  name: string;
  kind: "module" | "component";
  pkg: string;
  relPath: string;
  count: number;
  file: string;
  line: number;
}

export interface MdSlotSummary {
  key: string;
  host: string;
  pkg: string;
  area: AreaKind;
  file: string;
  line: number;
  data: string;
  code: string | null;
  summary: string;
  contributors: MdSlotContributorSummary[];
}

export interface MdIndexPart {
  modules: MdModuleSummary[];
  ifaces: MdIfaceSummary[];
  http: MdHttpSummary[];
  cli: MdCliSummary[];
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}

export interface MdBaseIndex extends MdIndexPart {
  version: 1;
  git: { sha: string; date: string; shortDate: string; subject: string };
  kernelCount: number;
  slots: MdSlotSummary[];
}

export interface MdPluginIndex extends MdIndexPart {
  version: 1;
  pkg: string;
  slug: string;
  componentCount: number;
}

export interface MdGuidePageEntry {
  slug: string;
  titleEn: string;
  titleZh: string;
  descriptionEn: string;
  descriptionZh: string;
  children?: MdGuidePageEntry[];
}

export interface MdGuideSectionEntry {
  id: string;
  titleEn: string;
  titleZh: string;
  pages: MdGuidePageEntry[];
}

export interface MdGuidesNav {
  version: 1;
  sections: MdGuideSectionEntry[];
}

export interface RenderedMarkdownBundle {
  /** Base platform reference files, relative to `reference/base/`. */
  baseFiles: Map<string, string>;
  baseIndex: MdBaseIndex;
  /** Per-plugin reference files, keyed by plugin slug; inner paths relative to `reference/plugins/<slug>/`. */
  plugins: Map<string, { index: MdPluginIndex; files: Map<string, string> }>;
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

/** Deterministic, path-safe directory slug for a plugin npm package name. */
export function pluginSlugOf(pkgName: string): string {
  const stripped = pkgName.startsWith("@penguinharness/")
    ? pkgName.slice("@penguinharness/".length)
    : pkgName.replace(/^@/, "").replaceAll("/", "-");
  let slug = slugOf(stripped) || "plugin";
  const stem = slug.split(".")[0]?.toLowerCase() ?? "";
  if (WINDOWS_RESERVED.has(stem)) slug = `_${slug}`;
  return slug;
}

/** Escape text for safe inclusion inside a single Markdown table cell. */
export function escapeMdCell(raw: string): string {
  return raw
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function docBody(doc: ParsedDoc): string {
  const md = doc.markdown.trim();
  if (md) return md;
  return doc.summary.trim();
}

function renderJsDocTags(doc: ParsedDoc): string {
  const tags = doc.tags.filter((t) => t.markdown.trim().length > 0);
  if (tags.length === 0) return "";
  const lines: string[] = [];
  for (const t of tags) {
    const label = t.name ? `\`@${t.tag} ${t.name}\`` : `\`@${t.tag}\``;
    lines.push(`- ${label}: ${t.markdown.trim()}`);
  }
  return lines.join("\n");
}

function renderMembersMd(members: readonly MemberItem[]): string {
  if (members.length === 0) return "";
  const lines: string[] = [];
  lines.push("## Members", "");
  lines.push("| Name | Kind | Signature | Summary |");
  lines.push("| --- | --- | --- | --- |");
  for (const m of members) {
    lines.push(
      `| \`${escapeMdCell(m.name)}\` | ${m.kind} | \`${escapeMdCell(m.sig)}\` | ${escapeMdCell(m.doc.summary)} |`,
    );
  }
  const detailed = members.filter(
    (m) => m.doc.markdown.trim().length > m.doc.summary.trim().length,
  );
  if (detailed.length > 0) {
    lines.push("");
    for (const m of detailed) {
      lines.push(`### \`${m.name}\``, "");
      lines.push("```ts", m.sig, "```", "");
      lines.push(docBody(m.doc), "");
    }
  }
  return lines.join("\n");
}

function renderNodeCommonMd(
  node: NodeBase,
  kindLabel: "Module" | "Component",
  relToRefRoot: string,
  extraMeta: string[] = [],
): string {
  const lines: string[] = [];
  lines.push(`# ${node.name}`, "");
  const metaParts = [
    `**Kind:** ${kindLabel}`,
    `**Package:** \`${node.pkg}\``,
    `**Area:** \`${node.area}\``,
    `**Source:** \`${node.file}:${node.line}\``,
    ...extraMeta,
  ];
  lines.push(metaParts.join(" · "), "");

  const body = docBody(node.doc);
  if (body) lines.push(body, "");
  const tags = renderJsDocTags(node.doc);
  if (tags) lines.push(tags, "");

  if (node.rawDecl.trim()) {
    lines.push("## Declaration", "", "```ts", node.rawDecl.trim(), "```", "");
  }

  if (node.uses.length > 0) {
    lines.push("## Dependencies (`@Use`)", "");
    lines.push("| Field | Interface / Type | From |");
    lines.push("| --- | --- | --- |");
    for (const u of node.uses) {
      lines.push(
        `| \`${escapeMdCell(u.field)}\` | \`${escapeMdCell(u.type)}\` | ${u.from ? `\`${escapeMdCell(u.from)}\`` : "—"} |`,
      );
    }
    lines.push("");
  }

  if (node.provides.length > 0) {
    lines.push("## Provides (`@Provide`)", "");
    lines.push("| Field | Interface / Type |");
    lines.push("| --- | --- |");
    for (const p of node.provides) {
      lines.push(`| \`${escapeMdCell(p.field)}\` | \`${escapeMdCell(p.type)}\` |`);
    }
    lines.push("");
  }

  if (node.binds.length > 0) {
    lines.push("## Bindings (`@Bind`)", "");
    lines.push("| Field | Slot Contribution ID | Type |");
    lines.push("| --- | --- | --- |");
    for (const b of node.binds) {
      lines.push(
        `| \`${escapeMdCell(b.field)}\` | \`${escapeMdCell(b.id)}\` | \`${escapeMdCell(b.type)}\` |`,
      );
    }
    lines.push("");
  }

  if (node.exports.length > 0) {
    lines.push("## Exports", "");
    lines.push(node.exports.map((e) => `- \`${e}\``).join("\n"), "");
  }

  const slotKeys = Object.keys(node.contributes);
  if (slotKeys.length > 0) {
    lines.push("## Contributes", "");
    lines.push(
      `Target slots: ${slotKeys.map((sk) => `[\`${sk}\`](${relToRefRoot}contributions.md#${slugOf(sk)})`).join(" · ")}`,
      "",
    );
    lines.push("```json", JSON.stringify(node.contributes, null, 2), "```", "");
  }

  if (node.methods.length > 0) {
    lines.push(renderMembersMd(node.methods), "");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function renderKernelIndexMd(exports: readonly KernelExport[]): string {
  const lines: string[] = [];
  lines.push("# `@prismshadow/penguin-core/kernel` Reference", "");
  lines.push(`Total exported symbols: **${exports.length}**`, "");
  const kinds: Array<{ kind: KernelExport["kind"]; title: string }> = [
    { kind: "decorator", title: "Decorators" },
    { kind: "function", title: "Functions" },
    { kind: "class", title: "Classes" },
    { kind: "interface", title: "Interfaces" },
    { kind: "type_alias", title: "Type Aliases" },
  ];
  for (const { kind, title } of kinds) {
    const group = exports.filter((e) => e.kind === kind);
    if (group.length === 0) continue;
    lines.push(`## ${title}`, "");
    lines.push("| Symbol | Summary |");
    lines.push("| --- | --- |");
    for (const k of group) {
      lines.push(
        `| [\`${escapeMdCell(k.name)}\`](./${k.slug}.md) | ${escapeMdCell(k.doc.summary)} |`,
      );
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderKernelSymbolMd(k: KernelExport): string {
  const lines: string[] = [];
  lines.push(`# ${k.name}`, "");
  lines.push(
    [
      `**Kind:** \`${k.kind}\``,
      k.isTypeOnly ? "**Type-only export**" : "**Value export**",
      `**Source:** \`${k.file}:${k.line}\``,
    ].join(" · "),
    "",
  );

  const body = docBody(k.doc);
  if (body) lines.push(body, "");
  const tags = renderJsDocTags(k.doc);
  if (tags) lines.push(tags, "");

  lines.push("## Import", "", "```ts", k.importStmt, "```", "");
  lines.push("## Signature", "", "```ts", k.sig, "```", "");

  if (k.params.length > 0) {
    lines.push("## Parameters", "");
    lines.push("| Name | Type | Optional | Default |");
    lines.push("| --- | --- | --- | --- |");
    for (const p of k.params) {
      lines.push(
        `| \`${p.rest ? "..." : ""}${escapeMdCell(p.name)}\` | \`${escapeMdCell(p.type)}\` | ${p.optional ? "yes" : "no"} | ${p.defaultVal ? `\`${escapeMdCell(p.defaultVal)}\`` : "—"} |`,
      );
    }
    lines.push("");
  }

  if (k.expandedOptions && k.expandedOptions.members.length > 0) {
    lines.push(
      `## Options (\`${k.expandedOptions.paramName}: ${k.expandedOptions.typeName}\`)`,
      "",
    );
    lines.push("| Option | Signature | Summary |");
    lines.push("| --- | --- | --- |");
    for (const m of k.expandedOptions.members) {
      lines.push(
        `| \`${escapeMdCell(m.name)}\` | \`${escapeMdCell(m.sig)}\` | ${escapeMdCell(m.doc.summary)} |`,
      );
    }
    lines.push("");
  }

  if (k.members.length > 0) {
    lines.push(renderMembersMd(k.members), "");
  }

  if (k.variants.length > 0) {
    lines.push("## Variants", "");
    for (const v of k.variants) {
      const desc = v.doc.summary.trim() ? ` — ${v.doc.summary.trim()}` : "";
      lines.push(`- \`${v.type}\`${desc}`);
    }
    lines.push("");
  }

  if (k.references.length > 0) {
    lines.push("## Related Symbols", "");
    lines.push(k.references.map((r) => `\`${r}\``).join(" · "), "");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function renderIfaceMd(it: IfaceRecord): string {
  const lines: string[] = [];
  lines.push(`# ${it.name}`, "");
  lines.push(
    [
      "**Kind:** `@Interface`",
      `**Package:** \`${it.pkg}\``,
      `**Area:** \`${it.area}\``,
      `**Source:** \`${it.file}:${it.line}\``,
    ].join(" · "),
    "",
  );
  const body = docBody(it.doc);
  if (body) lines.push(body, "");
  const tags = renderJsDocTags(it.doc);
  if (tags) lines.push(tags, "");

  if (it.rawDecl.trim()) {
    lines.push("## Declaration", "", "```ts", it.rawDecl.trim(), "```", "");
  }
  if (it.members.length > 0) {
    lines.push(renderMembersMd(it.members), "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderHttpMd(g: HttpContribRecord): string {
  const lines: string[] = [];
  lines.push(`# ${g.cls} (HTTP API)`, "");
  lines.push([`**Package:** \`${g.pkg}\``, `**Source:** \`${g.file}:${g.line}\``].join(" · "), "");
  const body = docBody(g.doc);
  if (body) lines.push(body, "");

  if (g.entries.length > 0) {
    lines.push("## Mounts (`HttpModule.routes`)", "");
    lines.push("| ID | Prefix | Auth | Order | Origin |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const e of g.entries) {
      lines.push(
        `| \`${escapeMdCell(e.id)}\` | \`${escapeMdCell(e.prefix || "/")}\` | \`${escapeMdCell(e.auth || "—")}\` | ${escapeMdCell(String(e.order ?? "—"))} | ${e.origin ? `\`${escapeMdCell(e.origin)}\`` : "—"} |`,
      );
    }
    lines.push("");
  }

  if (g.endpoints.length > 0) {
    lines.push("## Endpoints", "");
    lines.push("| Method | Path | Auth | Source |");
    lines.push("| --- | --- | --- | --- |");
    for (const ep of g.endpoints) {
      const fullPath = mergeHonoPath(ep.mountPrefix, ep.path);
      const src = `${ep.file ?? g.file}:${ep.line}`;
      lines.push(
        `| \`${escapeMdCell(ep.method)}\` | \`${escapeMdCell(fullPath)}\` | ${ep.auth ? `\`${escapeMdCell(ep.auth)}\`` : "—"} | \`${escapeMdCell(src)}\` |`,
      );
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function renderCliMd(c: CliCommandRecord): string {
  const lines: string[] = [];
  lines.push(`# \`penguin ${c.name}\``, "");
  lines.push(
    [
      `**Package:** \`${c.pkg}\``,
      `**Slot:** \`${c.slot}\``,
      `**Source:** \`${c.file}:${c.line}\``,
    ].join(" · "),
    "",
  );
  if (c.brief) lines.push(c.brief, "");
  if (c.briefZh) lines.push(`> ${c.briefZh}`, "");
  const body = docBody(c.doc);
  if (body && body !== c.brief) lines.push(body, "");

  if (c.subcommands.length > 0) {
    lines.push("## Subcommands", "");
    lines.push(c.subcommands.map((s) => `- \`penguin ${c.name} ${s}\``).join("\n"), "");
  }

  if (c.options.length > 0) {
    lines.push("## Options", "");
    lines.push("| Flag | Command | Required | Description |");
    lines.push("| --- | --- | --- | --- |");
    for (const o of c.options) {
      lines.push(
        `| \`${escapeMdCell(o.flag)}\` | ${o.command ? `\`${escapeMdCell(o.command)}\`` : "—"} | ${o.required ? "yes" : "no"} | ${escapeMdCell(o.desc)} |`,
      );
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function renderModuleWithChildrenMd(
  m: ModuleRecord,
  relToRefRoot: string,
  childLinkOf: (target: ModuleRecord | ComponentRecord) => string | null,
): string {
  const base = renderNodeCommonMd(m, "Module", relToRefRoot);
  if (m.resolvedChildren.length === 0) return base;
  const lines: string[] = [base.trimEnd(), "", "## Children", ""];
  lines.push("| Name | Kind | Via | Summary |");
  lines.push("| --- | --- | --- | --- |");
  for (const ch of m.resolvedChildren) {
    const link = ch.target ? childLinkOf(ch.target) : null;
    const nameCell = link
      ? `[\`${escapeMdCell(ch.name)}\`](${link})`
      : `\`${escapeMdCell(ch.name)}\``;
    const summary = ch.target ? escapeMdCell(ch.target.doc.summary) : "";
    lines.push(
      `| ${nameCell} | ${ch.kind} | ${ch.viaSlot ? `\`${escapeMdCell(ch.viaSlot)}\`` : "children"} | ${summary} |`,
    );
  }
  lines.push("");
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderPluginOverviewMd(params: {
  pkg: string;
  slug: string;
  modules: readonly ModuleRecord[];
  components: readonly ComponentRecord[];
  ifaces: readonly IfaceRecord[];
  http: readonly HttpContribRecord[];
  cli: readonly CliCommandRecord[];
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}): string {
  const { pkg, modules, components, ifaces, http, cli, slotContribs } = params;
  const lines: string[] = [];
  lines.push(`# Plugin: \`${pkg}\``, "");

  const leadDoc =
    components.find((c) => c.contributes["PluginLibraryModule.cards"])?.doc ??
    modules[0]?.doc ??
    components[0]?.doc;
  const leadSummary = leadDoc ? docBody(leadDoc) : "";
  if (leadSummary) lines.push(leadSummary, "");

  // Extract card metadata if contributed
  const cardComp = components.find((c) =>
    Array.isArray(c.contributes["PluginLibraryModule.cards"]),
  );
  const cards = (cardComp?.contributes["PluginLibraryModule.cards"] ?? []) as Array<
    Record<string, unknown>
  >;
  if (cards.length > 0) {
    const card = cards[0]!;
    const meta: string[] = [];
    if (typeof card.title === "string") meta.push(`**Title:** ${card.title}`);
    if (typeof card.titleZh === "string") meta.push(`**中文标题:** ${card.titleZh}`);
    if (typeof card.category === "string") meta.push(`**Category:** \`${card.category}\``);
    if (meta.length > 0) lines.push(meta.join(" · "), "");
    if (typeof card.shortDescription === "string") lines.push(card.shortDescription, "");
    if (typeof card.descriptionZh === "string") lines.push(`> ${card.descriptionZh}`, "");
  }

  if (modules.length > 0) {
    lines.push("## Modules", "");
    lines.push("| Module | Source | Summary |");
    lines.push("| --- | --- | --- |");
    for (const m of modules) {
      lines.push(
        `| [\`${escapeMdCell(m.name)}\`](./modules/${m.slug}.md) | \`${escapeMdCell(m.file)}:${m.line}\` | ${escapeMdCell(m.doc.summary)} |`,
      );
    }
    lines.push("");
  }

  if (components.length > 0) {
    lines.push("## Components", "");
    lines.push("| Component | Source | Contributes | Summary |");
    lines.push("| --- | --- | --- | --- |");
    for (const c of components) {
      const slots =
        Object.keys(c.contributes)
          .map((k) => `\`${k}\``)
          .join(", ") || "—";
      lines.push(
        `| [\`${escapeMdCell(c.name)}\`](./components/${c.slug}.md) | \`${escapeMdCell(c.file)}:${c.line}\` | ${escapeMdCell(slots)} | ${escapeMdCell(c.doc.summary)} |`,
      );
    }
    lines.push("");
  }

  if (ifaces.length > 0) {
    lines.push("## Interfaces", "");
    lines.push("| Interface | Members | Summary |");
    lines.push("| --- | --- | --- |");
    for (const it of ifaces) {
      lines.push(
        `| [\`${escapeMdCell(it.name)}\`](./interfaces/${it.slug}.md) | ${it.members.length} | ${escapeMdCell(it.doc.summary)} |`,
      );
    }
    lines.push("");
  }

  if (http.length > 0) {
    lines.push("## HTTP APIs", "");
    lines.push("| Route Group | Prefixes | Endpoints | Summary |");
    lines.push("| --- | --- | --- | --- |");
    for (const g of http) {
      const prefixes = g.entries.map((e) => `\`${e.prefix || "/"}\``).join(", ") || "—";
      lines.push(
        `| [\`${escapeMdCell(g.cls)}\`](./apis/http/${g.slug}.md) | ${escapeMdCell(prefixes)} | ${g.endpoints.length} | ${escapeMdCell(g.doc.summary)} |`,
      );
    }
    lines.push("");
  }

  if (cli.length > 0) {
    lines.push("## CLI Commands", "");
    lines.push("| Command | Summary |");
    lines.push("| --- | --- |");
    for (const c of cli) {
      lines.push(
        `| [\`penguin ${escapeMdCell(c.name)}\`](./apis/cli/${c.slug}.md) | ${escapeMdCell(c.brief)} |`,
      );
    }
    lines.push("");
  }

  const contribSlots = Object.keys(slotContribs).sort();
  if (contribSlots.length > 0) {
    lines.push("## Slot Contributions", "");
    for (const sk of contribSlots) {
      const items = slotContribs[sk] ?? [];
      lines.push(
        `- [\`${sk}\`](../../contributions.md#${slugOf(sk)}): ${items.map((x) => `\`${x.name}\` (${x.count})`).join(", ")}`,
      );
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * Partition `ExtractedData` into base platform Markdown docs + per-plugin Markdown docs,
 * emitting both the rendered Markdown files and compact JSON indexes used by runtime hot-update.
 */
export function renderMarkdownBundle(data: ExtractedData): RenderedMarkdownBundle {
  const baseFiles = new Map<string, string>();
  const pluginBuckets = new Map<
    string,
    {
      pkg: string;
      slug: string;
      modules: ModuleRecord[];
      components: ComponentRecord[];
      ifaces: IfaceRecord[];
      http: HttpContribRecord[];
      cli: CliCommandRecord[];
    }
  >();

  const getBucket = (pkg: string) => {
    let b = pluginBuckets.get(pkg);
    if (!b) {
      b = {
        pkg,
        slug: pluginSlugOf(pkg),
        modules: [],
        components: [],
        ifaces: [],
        http: [],
        cli: [],
      };
      pluginBuckets.set(pkg, b);
    }
    return b;
  };

  const isPluginPkg = (pkg: string, area?: AreaKind): boolean =>
    area === "plugin" || pkg.startsWith("@penguinharness/");

  const baseModules: ModuleRecord[] = [];
  const baseComponents: ComponentRecord[] = [];
  const baseIfaces: IfaceRecord[] = [];
  const baseHttp: HttpContribRecord[] = [];
  const baseCli: CliCommandRecord[] = [];

  for (const m of data.modules) {
    if (isPluginPkg(m.pkg, m.area)) getBucket(m.pkg).modules.push(m);
    else baseModules.push(m);
  }
  for (const c of data.components) {
    if (isPluginPkg(c.pkg, c.area)) getBucket(c.pkg).components.push(c);
    else baseComponents.push(c);
  }
  for (const it of data.ifaces) {
    if (isPluginPkg(it.pkg, it.area)) getBucket(it.pkg).ifaces.push(it);
    else baseIfaces.push(it);
  }
  for (const h of data.httpContribs) {
    if (isPluginPkg(h.pkg)) getBucket(h.pkg).http.push(h);
    else baseHttp.push(h);
  }
  for (const c of data.cliCommands) {
    if (isPluginPkg(c.pkg)) getBucket(c.pkg).cli.push(c);
    else baseCli.push(c);
  }

  // Build path lookup (relative to `reference/`) for cross-linking
  const nodeRefPath = new Map<ModuleRecord | ComponentRecord, string>();
  for (const m of baseModules) nodeRefPath.set(m, `modules/${m.slug}.md`);
  for (const c of baseComponents) {
    const parentSlug = c.primaryParent ? c.primaryParent.slug : "standalone";
    nodeRefPath.set(c, `modules/${parentSlug}/components/${c.slug}.md`);
  }
  for (const b of pluginBuckets.values()) {
    for (const m of b.modules) nodeRefPath.set(m, `plugins/${b.slug}/modules/${m.slug}.md`);
    for (const c of b.components) nodeRefPath.set(c, `plugins/${b.slug}/components/${c.slug}.md`);
  }

  const relFromTo = (fromFile: string, toFile: string): string => {
    const fromParts = fromFile.split("/").slice(0, -1);
    const toParts = toFile.split("/");
    let i = 0;
    while (i < fromParts.length && i < toParts.length - 1 && fromParts[i] === toParts[i]) i++;
    const up = fromParts.length - i;
    const prefix = up === 0 ? "./" : "../".repeat(up);
    return `${prefix}${toParts.slice(i).join("/")}`;
  };

  // 1. Kernel docs (base)
  baseFiles.set("kernel/index.md", renderKernelIndexMd(data.kernel.exports));
  for (const k of data.kernel.exports) {
    baseFiles.set(`kernel/${k.slug}.md`, renderKernelSymbolMd(k));
  }

  // 2. Base modules & base components (only link base children from base module pages so deactivated plugins never leave broken links!)
  const baseNodeSet = new Set<ModuleRecord | ComponentRecord>([...baseModules, ...baseComponents]);
  for (const m of baseModules) {
    const thisPath = `modules/${m.slug}.md`;
    const filteredMod: ModuleRecord = {
      ...m,
      resolvedChildren: m.resolvedChildren.filter((ch) => !ch.target || baseNodeSet.has(ch.target)),
    };
    baseFiles.set(
      thisPath,
      renderModuleWithChildrenMd(filteredMod, "../", (target) => {
        const dst = nodeRefPath.get(target);
        return dst ? relFromTo(thisPath, dst) : null;
      }),
    );
  }
  for (const c of baseComponents) {
    const parentSlug = c.primaryParent ? c.primaryParent.slug : "standalone";
    const thisPath = `modules/${parentSlug}/components/${c.slug}.md`;
    const parentLink =
      c.primaryParent && baseNodeSet.has(c.primaryParent)
        ? `**Parent Module:** [\`${c.primaryParent.name}\`](${relFromTo(thisPath, `modules/${c.primaryParent.slug}.md`)})`
        : "";
    baseFiles.set(
      thisPath,
      renderNodeCommonMd(c, "Component", "../../../", parentLink ? [parentLink] : []),
    );
  }

  // 3. Base interfaces, HTTP, CLI
  for (const it of baseIfaces) {
    baseFiles.set(`interfaces/${it.slug}.md`, renderIfaceMd(it));
  }
  for (const h of baseHttp) {
    baseFiles.set(`apis/http/${h.slug}.md`, renderHttpMd(h));
  }
  for (const c of baseCli) {
    baseFiles.set(`apis/cli/${c.slug}.md`, renderCliMd(c));
  }

  // Build contributor package lookup for slots
  const nodeByFileAndName = new Map<string, ModuleRecord | ComponentRecord>();
  for (const n of [...data.modules, ...data.components]) {
    nodeByFileAndName.set(`${n.file}#${n.name}`, n);
  }

  const baseSlotContribs: Record<string, MdSlotContributorSummary[]> = {};
  const pluginSlotContribsByPkg = new Map<string, Record<string, MdSlotContributorSummary[]>>();
  const baseSlots: MdSlotSummary[] = [];

  for (const s of data.slots) {
    const baseContribs: MdSlotContributorSummary[] = [];
    for (const c of s.contributors) {
      const node = nodeByFileAndName.get(`${c.file}#${c.name}`);
      const pkg = node?.pkg ?? s.pkg;
      const relPath = (node ? nodeRefPath.get(node) : undefined) ?? "";
      const entry: MdSlotContributorSummary = {
        name: c.name,
        kind: c.kind,
        pkg,
        relPath,
        count: c.count,
        file: c.file,
        line: c.line,
      };
      if (isPluginPkg(pkg, node?.area)) {
        let map = pluginSlotContribsByPkg.get(pkg);
        if (!map) {
          map = {};
          pluginSlotContribsByPkg.set(pkg, map);
        }
        (map[s.key] ??= []).push(entry);
      } else {
        baseContribs.push(entry);
      }
    }
    baseSlotContribs[s.key] = baseContribs;
    baseSlots.push({
      key: s.key,
      host: s.host,
      pkg: s.pkg,
      area: s.area,
      file: s.file,
      line: s.line,
      data: s.data,
      code: s.code,
      summary: s.doc.summary,
      contributors: baseContribs,
    });
  }

  const baseIndex: MdBaseIndex = {
    version: 1,
    git: data.git,
    kernelCount: data.kernel.exports.length,
    modules: baseModules.map((m) => ({
      name: m.name,
      slug: m.slug,
      pkg: m.pkg,
      area: m.area,
      file: m.file,
      line: m.line,
      summary: m.doc.summary,
      relPath: `modules/${m.slug}.md`,
      childCount: m.resolvedChildren.filter((ch) => !ch.target || baseNodeSet.has(ch.target))
        .length,
      provides: m.provides.map((p) => p.type),
    })),
    ifaces: baseIfaces.map((it) => ({
      name: it.name,
      slug: it.slug,
      pkg: it.pkg,
      area: it.area,
      file: it.file,
      line: it.line,
      summary: it.doc.summary,
      relPath: `interfaces/${it.slug}.md`,
      memberCount: it.members.length,
    })),
    http: baseHttp.map((h) => ({
      cls: h.cls,
      slug: h.slug,
      pkg: h.pkg,
      file: h.file,
      line: h.line,
      summary: h.doc.summary,
      relPath: `apis/http/${h.slug}.md`,
      prefixes: h.entries.map((e) => e.prefix || "/"),
      endpointCount: h.endpoints.length,
    })),
    cli: baseCli.map((c) => ({
      name: c.name,
      slug: c.slug,
      pkg: c.pkg,
      file: c.file,
      line: c.line,
      brief: c.brief,
      relPath: `apis/cli/${c.slug}.md`,
      subcommandCount: c.subcommands.length,
    })),
    slotContribs: baseSlotContribs,
    slots: baseSlots,
  };

  // 4. Per-plugin docs
  const plugins = new Map<string, { index: MdPluginIndex; files: Map<string, string> }>();
  for (const b of [...pluginBuckets.values()].sort((x, y) => x.slug.localeCompare(y.slug))) {
    const files = new Map<string, string>();
    const pSlotContribs = pluginSlotContribsByPkg.get(b.pkg) ?? {};

    for (const m of b.modules) {
      const thisPath = `plugins/${b.slug}/modules/${m.slug}.md`;
      files.set(
        `modules/${m.slug}.md`,
        renderModuleWithChildrenMd(m, "../../../", (target) => {
          const dst = nodeRefPath.get(target);
          return dst ? relFromTo(thisPath, dst) : null;
        }),
      );
    }
    for (const c of b.components) {
      const thisPath = `plugins/${b.slug}/components/${c.slug}.md`;
      const parentDst = c.primaryParent ? nodeRefPath.get(c.primaryParent) : undefined;
      const parentLink =
        c.primaryParent && parentDst
          ? `**Host / Parent Module:** [\`${c.primaryParent.name}\`](${relFromTo(thisPath, parentDst)})`
          : "";
      files.set(
        `components/${c.slug}.md`,
        renderNodeCommonMd(c, "Component", "../../../", parentLink ? [parentLink] : []),
      );
    }
    for (const it of b.ifaces) {
      files.set(`interfaces/${it.slug}.md`, renderIfaceMd(it));
    }
    for (const h of b.http) {
      files.set(`apis/http/${h.slug}.md`, renderHttpMd(h));
    }
    for (const c of b.cli) {
      files.set(`apis/cli/${c.slug}.md`, renderCliMd(c));
    }

    files.set(
      "index.md",
      renderPluginOverviewMd({
        pkg: b.pkg,
        slug: b.slug,
        modules: b.modules,
        components: b.components,
        ifaces: b.ifaces,
        http: b.http,
        cli: b.cli,
        slotContribs: pSlotContribs,
      }),
    );

    const pIndex: MdPluginIndex = {
      version: 1,
      pkg: b.pkg,
      slug: b.slug,
      componentCount: b.components.length,
      modules: b.modules.map((m) => ({
        name: m.name,
        slug: m.slug,
        pkg: m.pkg,
        area: m.area,
        file: m.file,
        line: m.line,
        summary: m.doc.summary,
        relPath: `plugins/${b.slug}/modules/${m.slug}.md`,
        childCount: m.resolvedChildren.length,
        provides: m.provides.map((p) => p.type),
      })),
      ifaces: b.ifaces.map((it) => ({
        name: it.name,
        slug: it.slug,
        pkg: it.pkg,
        area: it.area,
        file: it.file,
        line: it.line,
        summary: it.doc.summary,
        relPath: `plugins/${b.slug}/interfaces/${it.slug}.md`,
        memberCount: it.members.length,
      })),
      http: b.http.map((h) => ({
        cls: h.cls,
        slug: h.slug,
        pkg: h.pkg,
        file: h.file,
        line: h.line,
        summary: h.doc.summary,
        relPath: `plugins/${b.slug}/apis/http/${h.slug}.md`,
        prefixes: h.entries.map((e) => e.prefix || "/"),
        endpointCount: h.endpoints.length,
      })),
      cli: b.cli.map((c) => ({
        name: c.name,
        slug: c.slug,
        pkg: c.pkg,
        file: c.file,
        line: c.line,
        brief: c.brief,
        relPath: `plugins/${b.slug}/apis/cli/${c.slug}.md`,
        subcommandCount: c.subcommands.length,
      })),
      slotContribs: pSlotContribs,
    };

    plugins.set(b.slug, { index: pIndex, files });
  }

  return { baseFiles, baseIndex, plugins };
}
