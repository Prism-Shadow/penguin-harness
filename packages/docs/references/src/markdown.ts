import fs from "node:fs";
import path from "node:path";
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

export interface MdModuleSummary {
  name: string;
  pkg: string;
  area: AreaKind;
  summary: string;
  relPath: string;
}

export interface MdIfaceSummary {
  name: string;
  pkg: string;
  area: AreaKind;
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

export interface MdBaseIndex {
  version: 1;
  git: { sha: string; shortDate: string };
  kernelCount: number;
  modules: MdModuleSummary[];
  ifaces: MdIfaceSummary[];
  http: MdHttpSummary[];
  cli: MdCliSummary[];
  slots: MdSlotSummary[];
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
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}

export interface MdGuidePageEntry {
  slug: string;
  titleEn: string;
  titleZh: string;
  descriptionEn: string;
  children?: MdGuidePageEntry[];
}

export interface MdGuidesNav {
  version: 1;
  sections: Array<{
    id: string;
    titleEn: string;
    titleZh: string;
    pages: MdGuidePageEntry[];
  }>;
}

export interface RenderedMarkdownBundle {
  baseFiles: Map<string, string>;
  baseIndex: MdBaseIndex;
  plugins: Map<string, { index: MdPluginIndex; files: Map<string, string> }>;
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
  let slug = slugOf(stripped) || "plugin";
  if (WINDOWS_RESERVED.has(slug.split(".")[0]?.toLowerCase() ?? "")) slug = `_${slug}`;
  return slug;
}

function escCell(raw: string): string {
  return raw
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function shortSummary(raw: string, max = 140): string {
  const clean = escCell(raw);
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function mdTable(headers: string[], rows: string[][]): string {
  if (rows.length === 0) return "";
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

function docBody(doc: ParsedDoc): string {
  return doc.markdown.trim() || doc.summary.trim();
}

function renderJsDocTags(doc: ParsedDoc): string {
  const tags = doc.tags.filter((t) => t.markdown.trim());
  return tags
    .map((t) => `- ${t.name ? `\`@${t.tag} ${t.name}\`` : `\`@${t.tag}\``}: ${t.markdown.trim()}`)
    .join("\n");
}

function renderMembersMd(members: readonly MemberItem[]): string {
  if (members.length === 0) return "";
  const lines = [
    "## Members",
    "",
    mdTable(
      ["Name", "Kind", "Signature", "Summary"],
      members.map((m) => [
        `\`${escCell(m.name)}\``,
        m.kind,
        `\`${escCell(m.sig)}\``,
        shortSummary(m.doc.summary),
      ]),
    ),
  ];
  for (const m of members) {
    if (m.doc.markdown.trim().length > m.doc.summary.trim().length) {
      lines.push("", `### \`${m.name}\``, "", "```ts", m.sig, "```", "", docBody(m.doc));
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
  const lines: string[] = [
    `# ${node.name}`,
    "",
    [
      `**Kind:** ${kindLabel}`,
      `**Package:** \`${node.pkg}\``,
      `**Area:** \`${node.area}\``,
      `**Source:** \`${node.file}:${node.line}\``,
      ...extraMeta,
    ].join(" · "),
    "",
  ];
  const body = docBody(node.doc);
  if (body) lines.push(body, "");
  const tags = renderJsDocTags(node.doc);
  if (tags) lines.push(tags, "");
  if (node.rawDecl.trim())
    lines.push("## Declaration", "", "```ts", node.rawDecl.trim(), "```", "");
  if (node.uses.length > 0) {
    lines.push(
      "## Dependencies (`@Use`)",
      "",
      mdTable(
        ["Field", "Interface / Type", "From"],
        node.uses.map((u) => [
          `\`${escCell(u.field)}\``,
          `\`${escCell(u.type)}\``,
          u.from ? `\`${escCell(u.from)}\`` : "—",
        ]),
      ),
      "",
    );
  }
  if (node.provides.length > 0) {
    lines.push(
      "## Provides (`@Provide`)",
      "",
      mdTable(
        ["Field", "Interface / Type"],
        node.provides.map((p) => [`\`${escCell(p.field)}\``, `\`${escCell(p.type)}\``]),
      ),
      "",
    );
  }
  if (node.binds.length > 0) {
    lines.push(
      "## Bindings (`@Bind`)",
      "",
      mdTable(
        ["Field", "Slot Contribution ID", "Type"],
        node.binds.map((b) => [
          `\`${escCell(b.field)}\``,
          `\`${escCell(b.id)}\``,
          `\`${escCell(b.type)}\``,
        ]),
      ),
      "",
    );
  }
  if (node.exports.length > 0) {
    lines.push("## Exports", "", node.exports.map((e) => `- \`${e}\``).join("\n"), "");
  }
  const slotKeys = Object.keys(node.contributes);
  if (slotKeys.length > 0) {
    lines.push(
      "## Contributes",
      "",
      `Target slots: ${slotKeys.map((sk) => `[\`${sk}\`](${relToRefRoot}contributions.md#${slugOf(sk)})`).join(" · ")}`,
      "",
      "```json",
      JSON.stringify(node.contributes, null, 2),
      "```",
      "",
    );
  }
  if (node.methods.length > 0) lines.push(renderMembersMd(node.methods), "");
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderKernelIndexMd(exports: readonly KernelExport[]): string {
  const lines = [
    "# `@prismshadow/penguin-core/kernel` Reference",
    "",
    `Total exported symbols: **${exports.length}**`,
    "",
  ];
  const groups: Array<[KernelExport["kind"], string]> = [
    ["decorator", "Decorators"],
    ["function", "Functions"],
    ["class", "Classes"],
    ["interface", "Interfaces"],
    ["type_alias", "Type Aliases"],
  ];
  for (const [kind, title] of groups) {
    const items = exports.filter((e) => e.kind === kind);
    if (items.length === 0) continue;
    lines.push(
      `## ${title}`,
      "",
      mdTable(
        ["Symbol", "Summary"],
        items.map((k) => [`[\`${escCell(k.name)}\`](./${k.slug}.md)`, shortSummary(k.doc.summary)]),
      ),
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderKernelSymbolMd(k: KernelExport): string {
  const lines = [
    `# ${k.name}`,
    "",
    [
      `**Kind:** \`${k.kind}\``,
      k.isTypeOnly ? "**Type-only export**" : "**Value export**",
      `**Source:** \`${k.file}:${k.line}\``,
    ].join(" · "),
    "",
  ];
  const body = docBody(k.doc);
  if (body) lines.push(body, "");
  const tags = renderJsDocTags(k.doc);
  if (tags) lines.push(tags, "");
  lines.push(
    "## Import",
    "",
    "```ts",
    k.importStmt,
    "```",
    "",
    "## Signature",
    "",
    "```ts",
    k.sig,
    "```",
    "",
  );
  if (k.params.length > 0) {
    lines.push(
      "## Parameters",
      "",
      mdTable(
        ["Name", "Type", "Optional", "Default"],
        k.params.map((p) => [
          `\`${p.rest ? "..." : ""}${escCell(p.name)}\``,
          `\`${escCell(p.type)}\``,
          p.optional ? "yes" : "no",
          p.defaultVal ? `\`${escCell(p.defaultVal)}\`` : "—",
        ]),
      ),
      "",
    );
  }
  if (k.expandedOptions && k.expandedOptions.members.length > 0) {
    lines.push(
      `## Options (\`${k.expandedOptions.paramName}: ${k.expandedOptions.typeName}\`)`,
      "",
      mdTable(
        ["Option", "Signature", "Summary"],
        k.expandedOptions.members.map((m) => [
          `\`${escCell(m.name)}\``,
          `\`${escCell(m.sig)}\``,
          shortSummary(m.doc.summary),
        ]),
      ),
      "",
    );
  }
  if (k.members.length > 0) lines.push(renderMembersMd(k.members), "");
  if (k.variants.length > 0) {
    lines.push(
      "## Variants",
      "",
      ...k.variants.map(
        (v) => `- \`${v.type}\`${v.doc.summary.trim() ? ` — ${v.doc.summary.trim()}` : ""}`,
      ),
      "",
    );
  }
  if (k.references.length > 0) {
    lines.push("## Related Symbols", "", k.references.map((r) => `\`${r}\``).join(" · "), "");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderIfaceMd(it: IfaceRecord): string {
  const lines = [
    `# ${it.name}`,
    "",
    `**Kind:** \`@Interface\` · **Package:** \`${it.pkg}\` · **Area:** \`${it.area}\` · **Source:** \`${it.file}:${it.line}\``,
    "",
  ];
  const body = docBody(it.doc);
  if (body) lines.push(body, "");
  const tags = renderJsDocTags(it.doc);
  if (tags) lines.push(tags, "");
  if (it.rawDecl.trim()) lines.push("## Declaration", "", "```ts", it.rawDecl.trim(), "```", "");
  if (it.members.length > 0) lines.push(renderMembersMd(it.members), "");
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderHttpMd(g: HttpContribRecord): string {
  const lines = [
    `# ${g.cls} (HTTP API)`,
    "",
    `**Package:** \`${g.pkg}\` · **Source:** \`${g.file}:${g.line}\``,
    "",
  ];
  const body = docBody(g.doc);
  if (body) lines.push(body, "");
  if (g.entries.length > 0) {
    lines.push(
      "## Mounts (`HttpModule.routes`)",
      "",
      mdTable(
        ["ID", "Prefix", "Auth", "Order", "Origin"],
        g.entries.map((e) => [
          `\`${escCell(e.id)}\``,
          `\`${escCell(e.prefix || "/")}\``,
          `\`${escCell(e.auth || "—")}\``,
          escCell(String(e.order ?? "—")),
          e.origin ? `\`${escCell(e.origin)}\`` : "—",
        ]),
      ),
      "",
    );
  }
  if (g.endpoints.length > 0) {
    lines.push(
      "## Endpoints",
      "",
      mdTable(
        ["Method", "Path", "Auth", "Source"],
        g.endpoints.map((ep) => [
          `\`${escCell(ep.method)}\``,
          `\`${escCell(mergeHonoPath(ep.mountPrefix, ep.path))}\``,
          ep.auth ? `\`${escCell(ep.auth)}\`` : "—",
          `\`${escCell(`${ep.file ?? g.file}:${ep.line}`)}\``,
        ]),
      ),
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderCliMd(c: CliCommandRecord): string {
  const lines = [
    `# \`penguin ${c.name}\``,
    "",
    `**Package:** \`${c.pkg}\` · **Slot:** \`${c.slot}\` · **Source:** \`${c.file}:${c.line}\``,
    "",
  ];
  if (c.brief) lines.push(c.brief, "");
  if (c.briefZh) lines.push(`> ${c.briefZh}`, "");
  const body = docBody(c.doc);
  if (body && body !== c.brief) lines.push(body, "");
  if (c.subcommands.length > 0) {
    lines.push(
      "## Subcommands",
      "",
      c.subcommands.map((s) => `- \`penguin ${c.name} ${s}\``).join("\n"),
      "",
    );
  }
  if (c.options.length > 0) {
    lines.push(
      "## Options",
      "",
      mdTable(
        ["Flag", "Command", "Required", "Description"],
        c.options.map((o) => [
          `\`${escCell(o.flag)}\``,
          o.command ? `\`${escCell(o.command)}\`` : "—",
          o.required ? "yes" : "no",
          escCell(o.desc),
        ]),
      ),
      "",
    );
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
  const rows = m.resolvedChildren.map((ch) => {
    const link = ch.target ? childLinkOf(ch.target) : null;
    const nameCell = link ? `[\`${escCell(ch.name)}\`](${link})` : `\`${escCell(ch.name)}\``;
    return [
      nameCell,
      ch.kind,
      ch.viaSlot ? `\`${escCell(ch.viaSlot)}\`` : "children",
      ch.target ? shortSummary(ch.target.doc.summary) : "",
    ];
  });
  return `${base.trimEnd()}\n\n## Children\n\n${mdTable(["Name", "Kind", "Via", "Summary"], rows)}\n`;
}

function readPluginPkgDescription(repo: string, subDir: string): string {
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(repo, "plugins", subDir, "package.json"), "utf8"),
    ) as { description?: unknown };
    return typeof raw.description === "string" ? raw.description.trim() : "";
  } catch {
    return "";
  }
}

function renderPluginOverviewMd(params: {
  repo: string;
  pkg: string;
  pkgSub: string;
  modules: readonly ModuleRecord[];
  components: readonly ComponentRecord[];
  ifaces: readonly IfaceRecord[];
  http: readonly HttpContribRecord[];
  cli: readonly CliCommandRecord[];
  slotContribs: Record<string, MdSlotContributorSummary[]>;
}): string {
  const { repo, pkg, pkgSub, modules, components, ifaces, http, cli, slotContribs } = params;
  const lines = [`# Plugin: \`${pkg}\``, ""];

  // Lead with real user-facing package/card metadata rather than internal build comments on *Plugin declaration classes.
  const cardComp = components.find((c) =>
    Array.isArray(c.contributes["PluginLibraryModule.cards"]),
  );
  const card = (
    (cardComp?.contributes["PluginLibraryModule.cards"] ?? []) as Array<Record<string, unknown>>
  )[0];
  if (card) {
    const meta: string[] = [];
    if (typeof card.title === "string") meta.push(`**Title:** ${card.title}`);
    if (typeof card.titleZh === "string") meta.push(`**中文:** ${card.titleZh}`);
    if (typeof card.category === "string") meta.push(`**Category:** \`${card.category}\``);
    if (meta.length > 0) lines.push(meta.join(" · "), "");
  }
  const pkgDesc = readPluginPkgDescription(repo, pkgSub);
  const shortDesc = typeof card?.shortDescription === "string" ? card.shortDescription.trim() : "";
  const lead = pkgDesc || shortDesc;
  if (lead) lines.push(lead, "");
  if (typeof card?.descriptionZh === "string" && card.descriptionZh.trim()) {
    lines.push(`> ${card.descriptionZh.trim()}`, "");
  }

  if (modules.length > 0) {
    lines.push(
      "## Modules",
      "",
      mdTable(
        ["Module", "Source", "Summary"],
        modules.map((m) => [
          `[\`${escCell(m.name)}\`](./modules/${m.slug}.md)`,
          `\`${escCell(m.file)}:${m.line}\``,
          shortSummary(m.doc.summary),
        ]),
      ),
      "",
    );
  }
  if (components.length > 0) {
    lines.push(
      "## Components",
      "",
      mdTable(
        ["Component", "Source", "Contributes"],
        components.map((c) => [
          `[\`${escCell(c.name)}\`](./components/${c.slug}.md)`,
          `\`${escCell(c.file)}:${c.line}\``,
          Object.keys(c.contributes)
            .map((k) => `\`${k}\``)
            .join(", ") || "—",
        ]),
      ),
      "",
    );
  }
  if (ifaces.length > 0) {
    lines.push(
      "## Interfaces",
      "",
      mdTable(
        ["Interface", "Members", "Summary"],
        ifaces.map((it) => [
          `[\`${escCell(it.name)}\`](./interfaces/${it.slug}.md)`,
          String(it.members.length),
          shortSummary(it.doc.summary),
        ]),
      ),
      "",
    );
  }
  if (http.length > 0) {
    lines.push(
      "## HTTP APIs",
      "",
      mdTable(
        ["Route Group", "Prefixes", "Endpoints"],
        http.map((g) => [
          `[\`${escCell(g.cls)}\`](./apis/http/${g.slug}.md)`,
          g.entries.map((e) => `\`${e.prefix || "/"}\``).join(", ") || "—",
          String(g.endpoints.length),
        ]),
      ),
      "",
    );
  }
  if (cli.length > 0) {
    lines.push(
      "## CLI Commands",
      "",
      mdTable(
        ["Command", "Summary"],
        cli.map((c) => [
          `[\`penguin ${escCell(c.name)}\`](./apis/cli/${c.slug}.md)`,
          shortSummary(c.brief),
        ]),
      ),
      "",
    );
  }
  const contribSlots = Object.keys(slotContribs).sort();
  if (contribSlots.length > 0) {
    lines.push(
      "## Slot Contributions",
      "",
      ...contribSlots.map(
        (sk) =>
          `- [\`${sk}\`](../../contributions.md#${slugOf(sk)}): ${(slotContribs[sk] ?? [])
            .map((x) => `\`${x.name}\` (${x.count})`)
            .join(", ")}`,
      ),
      "",
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/** Partition `ExtractedData` into base platform Markdown docs + per-plugin Markdown bundles. */
export function renderMarkdownBundle(data: ExtractedData): RenderedMarkdownBundle {
  const baseFiles = new Map<string, string>();
  const pluginBuckets = new Map<
    string,
    {
      pkg: string;
      pkgSub: string;
      slug: string;
      modules: ModuleRecord[];
      components: ComponentRecord[];
      ifaces: IfaceRecord[];
      http: HttpContribRecord[];
      cli: CliCommandRecord[];
    }
  >();

  const getBucket = (pkg: string, pkgSub?: string) => {
    let b = pluginBuckets.get(pkg);
    if (!b) {
      b = {
        pkg,
        pkgSub: pkgSub ?? (pkg.includes("/") ? pkg.slice(pkg.indexOf("/") + 1) : pkg),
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

  for (const m of data.modules)
    (isPluginPkg(m.pkg, m.area) ? getBucket(m.pkg, m.pkgSub).modules : baseModules).push(m);
  for (const c of data.components)
    (isPluginPkg(c.pkg, c.area) ? getBucket(c.pkg, c.pkgSub).components : baseComponents).push(c);
  for (const it of data.ifaces)
    (isPluginPkg(it.pkg, it.area) ? getBucket(it.pkg, it.pkgSub).ifaces : baseIfaces).push(it);
  for (const h of data.httpContribs)
    (isPluginPkg(h.pkg) ? getBucket(h.pkg).http : baseHttp).push(h);
  for (const c of data.cliCommands) (isPluginPkg(c.pkg) ? getBucket(c.pkg).cli : baseCli).push(c);

  const nodeRefPath = new Map<ModuleRecord | ComponentRecord, string>();
  for (const m of baseModules) nodeRefPath.set(m, `modules/${m.slug}.md`);
  for (const c of baseComponents) {
    nodeRefPath.set(
      c,
      `modules/${c.primaryParent ? c.primaryParent.slug : "standalone"}/components/${c.slug}.md`,
    );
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
    return `${up === 0 ? "./" : "../".repeat(up)}${toParts.slice(i).join("/")}`;
  };

  baseFiles.set("kernel/index.md", renderKernelIndexMd(data.kernel.exports));
  for (const k of data.kernel.exports)
    baseFiles.set(`kernel/${k.slug}.md`, renderKernelSymbolMd(k));

  const baseNodeSet = new Set<ModuleRecord | ComponentRecord>([...baseModules, ...baseComponents]);
  for (const m of baseModules) {
    const thisPath = `modules/${m.slug}.md`;
    const filteredMod: ModuleRecord = {
      ...m,
      resolvedChildren: m.resolvedChildren.filter((ch) => !ch.target || baseNodeSet.has(ch.target)),
    };
    baseFiles.set(
      thisPath,
      renderModuleWithChildrenMd(filteredMod, "../", (t) => {
        const dst = nodeRefPath.get(t);
        return dst ? relFromTo(thisPath, dst) : null;
      }),
    );
  }
  for (const c of baseComponents) {
    const thisPath = nodeRefPath.get(c)!;
    const parentLink =
      c.primaryParent && baseNodeSet.has(c.primaryParent)
        ? `**Parent Module:** [\`${c.primaryParent.name}\`](${relFromTo(thisPath, `modules/${c.primaryParent.slug}.md`)})`
        : "";
    baseFiles.set(
      thisPath,
      renderNodeCommonMd(c, "Component", "../../../", parentLink ? [parentLink] : []),
    );
  }
  for (const it of baseIfaces) baseFiles.set(`interfaces/${it.slug}.md`, renderIfaceMd(it));
  for (const h of baseHttp) baseFiles.set(`apis/http/${h.slug}.md`, renderHttpMd(h));
  for (const c of baseCli) baseFiles.set(`apis/cli/${c.slug}.md`, renderCliMd(c));

  const nodeByFileAndName = new Map<string, ModuleRecord | ComponentRecord>();
  for (const n of [...data.modules, ...data.components])
    nodeByFileAndName.set(`${n.file}#${n.name}`, n);

  const pluginSlotContribsByPkg = new Map<string, Record<string, MdSlotContributorSummary[]>>();
  const baseSlots: MdSlotSummary[] = data.slots.map((s) => {
    const baseContribs: MdSlotContributorSummary[] = [];
    for (const c of s.contributors) {
      const node = nodeByFileAndName.get(`${c.file}#${c.name}`);
      const pkg = node?.pkg ?? s.pkg;
      const entry: MdSlotContributorSummary = {
        name: c.name,
        pkg,
        relPath: (node ? nodeRefPath.get(node) : undefined) ?? "",
        count: c.count,
      };
      if (isPluginPkg(pkg, node?.area)) {
        const map = pluginSlotContribsByPkg.get(pkg) ?? {};
        pluginSlotContribsByPkg.set(pkg, map);
        (map[s.key] ??= []).push(entry);
      } else {
        baseContribs.push(entry);
      }
    }
    return {
      key: s.key,
      anchor: slugOf(s.key),
      host: s.host,
      pkg: s.pkg,
      file: s.file,
      line: s.line,
      data: s.data,
      code: s.code,
      summary: shortSummary(s.doc.summary, 200),
      contributors: baseContribs,
    };
  });

  const baseIndex: MdBaseIndex = {
    version: 1,
    git: { sha: data.git.sha, shortDate: data.git.shortDate },
    kernelCount: data.kernel.exports.length,
    modules: baseModules.map((m) => ({
      name: m.name,
      pkg: m.pkg,
      area: m.area,
      summary: shortSummary(m.doc.summary),
      relPath: `modules/${m.slug}.md`,
    })),
    ifaces: baseIfaces.map((it) => ({
      name: it.name,
      pkg: it.pkg,
      area: it.area,
      memberCount: it.members.length,
      summary: shortSummary(it.doc.summary),
      relPath: `interfaces/${it.slug}.md`,
    })),
    http: baseHttp.map((h) => ({
      cls: h.cls,
      pkg: h.pkg,
      prefixes: h.entries.map((e) => e.prefix || "/"),
      endpointCount: h.endpoints.length,
      summary: shortSummary(h.doc.summary),
      relPath: `apis/http/${h.slug}.md`,
    })),
    cli: baseCli.map((c) => ({
      name: c.name,
      pkg: c.pkg,
      subcommandCount: c.subcommands.length,
      brief: shortSummary(c.brief),
      relPath: `apis/cli/${c.slug}.md`,
    })),
    slots: baseSlots,
  };

  const plugins = new Map<string, { index: MdPluginIndex; files: Map<string, string> }>();
  for (const b of [...pluginBuckets.values()].sort((x, y) => x.slug.localeCompare(y.slug))) {
    const files = new Map<string, string>();
    const pSlotContribs = pluginSlotContribsByPkg.get(b.pkg) ?? {};
    for (const m of b.modules) {
      const thisPath = `plugins/${b.slug}/modules/${m.slug}.md`;
      files.set(
        `modules/${m.slug}.md`,
        renderModuleWithChildrenMd(m, "../../../", (t) => {
          const dst = nodeRefPath.get(t);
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
    for (const it of b.ifaces) files.set(`interfaces/${it.slug}.md`, renderIfaceMd(it));
    for (const h of b.http) files.set(`apis/http/${h.slug}.md`, renderHttpMd(h));
    for (const c of b.cli) files.set(`apis/cli/${c.slug}.md`, renderCliMd(c));
    files.set(
      "index.md",
      renderPluginOverviewMd({
        repo: data.repo,
        pkg: b.pkg,
        pkgSub: b.pkgSub,
        modules: b.modules,
        components: b.components,
        ifaces: b.ifaces,
        http: b.http,
        cli: b.cli,
        slotContribs: pSlotContribs,
      }),
    );

    plugins.set(b.slug, {
      files,
      index: {
        version: 1,
        pkg: b.pkg,
        slug: b.slug,
        componentCount: b.components.length,
        modules: b.modules.map((m) => ({
          name: m.name,
          pkg: m.pkg,
          area: m.area,
          summary: shortSummary(m.doc.summary),
          relPath: `plugins/${b.slug}/modules/${m.slug}.md`,
        })),
        ifaces: b.ifaces.map((it) => ({
          name: it.name,
          pkg: it.pkg,
          area: it.area,
          memberCount: it.members.length,
          summary: shortSummary(it.doc.summary),
          relPath: `plugins/${b.slug}/interfaces/${it.slug}.md`,
        })),
        http: b.http.map((h) => ({
          cls: h.cls,
          pkg: h.pkg,
          prefixes: h.entries.map((e) => e.prefix || "/"),
          endpointCount: h.endpoints.length,
          summary: shortSummary(h.doc.summary),
          relPath: `plugins/${b.slug}/apis/http/${h.slug}.md`,
        })),
        cli: b.cli.map((c) => ({
          name: c.name,
          pkg: c.pkg,
          subcommandCount: c.subcommands.length,
          brief: shortSummary(c.brief),
          relPath: `plugins/${b.slug}/apis/cli/${c.slug}.md`,
        })),
        slotContribs: pSlotContribs,
      },
    });
  }

  return { baseFiles, baseIndex, plugins };
}
