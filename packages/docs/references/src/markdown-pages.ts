import { escCell, mdTable, shortSummary } from "@prismshadow/penguin-library-toolchain/docs-schema";
import {
  renderCliPageMd,
  renderHttpPageMd,
  renderIfacePageMd,
  renderMembersSectionMd,
  renderNodePageMd,
  type MdPageMember,
} from "@prismshadow/penguin-library-toolchain/gen-docs";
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

const docBody = (doc: ParsedDoc): string => doc.markdown.trim() || doc.summary.trim();
const renderJsDocTags = (doc: ParsedDoc): string =>
  doc.tags
    .filter((t) => t.markdown.trim())
    .map((t) => `- ${t.name ? `\`@${t.tag} ${t.name}\`` : `\`@${t.tag}\``}: ${t.markdown.trim()}`)
    .join("\n");
const toPageMembers = (members: readonly MemberItem[]): MdPageMember[] =>
  members.map((m) => ({
    name: m.name,
    kind: m.kind,
    sig: m.sig,
    summary: m.doc.summary,
    markdown: docBody(m.doc),
  }));

export const renderNodeCommonMd = (
  node: NodeBase,
  kindLabel: "Module" | "Component",
  relToRefRoot: string,
  extraMeta: string[] = [],
): string =>
  renderNodePageMd({
    ...node,
    kind: kindLabel === "Module" ? "module" : "component",
    extraMeta,
    tagsMd: renderJsDocTags(node.doc),
    relToRefRoot,
    methods: toPageMembers(node.methods),
    includeMemberKind: true,
  });

export const renderIfaceMd = (it: IfaceRecord): string =>
  renderIfacePageMd({
    ...it,
    tagsMd: renderJsDocTags(it.doc),
    members: toPageMembers(it.members),
    includeMemberKind: true,
  });

export const renderHttpMd = (g: HttpContribRecord): string => renderHttpPageMd(g);
export const renderCliMd = (c: CliCommandRecord): string => renderCliPageMd(c);

export function renderKernelIndexMd(exports: readonly KernelExport[]): string {
  const groups: Array<[KernelExport["kind"], string]> = [
    ["decorator", "Decorators"],
    ["function", "Functions"],
    ["class", "Classes"],
    ["interface", "Interfaces"],
    ["type_alias", "Type Aliases"],
  ];
  const lines = [
    "# `@prismshadow/penguin-core/kernel` Reference",
    "",
    `Total exported symbols: **${exports.length}**`,
    "",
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
  const body = docBody(k.doc);
  const tags = renderJsDocTags(k.doc);
  const lines = [
    `# ${k.name}`,
    "",
    [
      `**Kind:** \`${k.kind}\``,
      k.isTypeOnly ? "**Type-only export**" : "**Value export**",
      `**Source:** \`${k.file}:${k.line}\``,
    ].join(" · "),
    "",
    ...(body ? [body, ""] : []),
    ...(tags ? [tags, ""] : []),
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
    ...(k.params.length > 0
      ? [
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
        ]
      : []),
    ...(k.expandedOptions && k.expandedOptions.members.length > 0
      ? [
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
        ]
      : []),
    ...(k.members.length > 0
      ? [renderMembersSectionMd(toPageMembers(k.members), "Members", true), ""]
      : []),
    ...(k.variants.length > 0
      ? [
          "## Variants",
          "",
          ...k.variants.map(
            (v) => `- \`${v.type}\`${v.doc.summary.trim() ? ` — ${v.doc.summary.trim()}` : ""}`,
          ),
          "",
        ]
      : []),
    ...(k.references.length > 0
      ? ["## Related Symbols", "", k.references.map((r) => `\`${r}\``).join(" · "), ""]
      : []),
  ];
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
