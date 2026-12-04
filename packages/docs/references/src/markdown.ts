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

export interface MdGuidePageEntry {
  slug: string;
  title: string;
  description: string;
  children?: MdGuidePageEntry[];
}

export interface MdGuidesNav {
  version: 1;
  sections: Array<{
    id: string;
    title: string;
    pages: MdGuidePageEntry[];
  }>;
}

export interface RenderedMarkdownBundle {
  baseFiles: Map<string, string>;
  baseIndex: MdBaseIndex;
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
  const cmdDisplay = c.name.split(".").join(" ");
  const lines = [
    `# \`penguin ${cmdDisplay}\``,
    "",
    `**Package:** \`${c.pkg}\` · **Slot:** \`${c.slot}\` · **Source:** \`${c.file}:${c.line}\``,
    "",
  ];
  if (c.brief) lines.push(c.brief, "");
  const body = docBody(c.doc);
  if (body && body !== c.brief) lines.push(body, "");
  if (c.subcommands.length > 0) {
    lines.push("## Subcommands", "", c.subcommands.map((s) => `- \`penguin ${s}\``).join("\n"), "");
  }
  if (c.options.length > 0) {
    const hasDesc = c.options.some((o) => o.desc.trim().length > 0);
    lines.push(
      "## Options",
      "",
      mdTable(
        hasDesc ? ["Flag", "Command", "Required", "Description"] : ["Flag", "Command", "Required"],
        c.options.map((o) => [
          `\`${escCell(o.flag)}\``,
          o.command ? `\`${escCell(o.command)}\`` : "—",
          o.required ? "yes" : "no",
          ...(hasDesc ? [escCell(o.desc)] : []),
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

/** Render base platform Markdown docs (kernel, core, library, server, cli, ui, and slot registry). Plugins generate and contribute their own docs via `penguin-gen-docs`. */
export function renderMarkdownBundle(data: ExtractedData): RenderedMarkdownBundle {
  const baseFiles = new Map<string, string>();
  const isPluginPkg = (pkg: string, area?: AreaKind): boolean =>
    area === "plugin" || pkg.startsWith("@penguinharness/");

  const baseModules = data.modules.filter((m) => !isPluginPkg(m.pkg, m.area));
  const baseComponents = data.components.filter((c) => !isPluginPkg(c.pkg, c.area));
  const baseIfaces = data.ifaces.filter((it) => !isPluginPkg(it.pkg, it.area));
  const baseHttp = data.httpContribs.filter((h) => !isPluginPkg(h.pkg));
  const baseCli = data.cliCommands.filter((c) => !isPluginPkg(c.pkg));

  const nodeRefPath = new Map<ModuleRecord | ComponentRecord, string>();
  for (const m of baseModules) nodeRefPath.set(m, `modules/${m.slug}.md`);
  for (const c of baseComponents) {
    nodeRefPath.set(
      c,
      `modules/${c.primaryParent ? c.primaryParent.slug : "standalone"}/components/${c.slug}.md`,
    );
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
  for (const n of [...baseModules, ...baseComponents]) {
    nodeByFileAndName.set(`${n.file}#${n.name}`, n);
  }

  const baseSlots: MdSlotSummary[] = data.slots.map((s) => {
    const baseContribs: MdSlotContributorSummary[] = [];
    for (const c of s.contributors) {
      const node = nodeByFileAndName.get(`${c.file}#${c.name}`);
      if (!node) continue;
      baseContribs.push({
        name: c.name,
        pkg: node.pkg,
        relPath: nodeRefPath.get(node) ?? "",
        count: c.count,
      });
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
      summary: shortSummary(s.doc.summary),
      contributors: baseContribs,
    };
  });

  const APP_CENTER_DOCK_KINDS = new Set(["terminal", "builtin-browser"]);
  const baseSystemApps: MdSystemAppSummary[] = [];
  const baseSessionWorkbenches: MdSessionWorkbenchSummary[] = [];
  for (const n of [...baseModules, ...baseComponents]) {
    const relPath = nodeRefPath.get(n) ?? "";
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
        baseSystemApps.push({
          key,
          title,
          path: routePath,
          order,
          admin: p.admin === true,
          pkg: n.pkg,
          moduleName: n.name,
          relPath,
          summary: shortSummary(n.doc.summary),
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
        baseSessionWorkbenches.push({
          kind,
          title,
          order,
          appCenterDirectory: APP_CENTER_DOCK_KINDS.has(kind),
          pkg: n.pkg,
          moduleName: n.name,
          relPath,
          summary: shortSummary(n.doc.summary),
        });
      }
    }
  }
  baseSystemApps.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  baseSessionWorkbenches.sort((a, b) => a.order - b.order || a.kind.localeCompare(b.kind));

  const baseIndex: MdBaseIndex = {
    version: 1,
    git: data.git,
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
    systemApps: baseSystemApps,
    sessionWorkbenches: baseSessionWorkbenches,
  };

  return { baseFiles, baseIndex };
}
