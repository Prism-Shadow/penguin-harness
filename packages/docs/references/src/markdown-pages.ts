import { escCell, mdTable, shortSummary } from "@prismshadow/penguin-library-toolchain/docs-schema";
import type {
  CliCommandRecord,
  ComponentRecord,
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

export function renderNodeCommonMd(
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

export function renderKernelIndexMd(exports: readonly KernelExport[]): string {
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

export function renderKernelSymbolMd(k: KernelExport): string {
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

export function renderIfaceMd(it: IfaceRecord): string {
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

export function renderHttpMd(g: HttpContribRecord): string {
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

export function renderCliMd(c: CliCommandRecord): string {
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

export function renderModuleWithChildrenMd(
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
