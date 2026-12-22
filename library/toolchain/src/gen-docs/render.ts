import { escCell, mdTable, shortSummary, slugOf } from "../docs-schema.js";
import type { MdPluginIndex } from "../docs-schema.js";
import type {
  ExtractedCli,
  ExtractedHttp,
  ExtractedIface,
  ExtractedMember,
  ExtractedNode,
  ExtractedPackageDocs,
  ParsedJsDoc,
} from "./types.js";

const code = (s: string): string => `\`${escCell(s)}\``;
const optCode = (s: string | undefined): string => (s ? code(s) : "—");
const bodyOf = (doc?: ParsedJsDoc): string => doc?.markdown.trim() || doc?.summary.trim() || "";
const section = (heading: string, body: string): string[] =>
  body ? [`## ${heading}`, "", body, ""] : [];
const finish = (lines: readonly string[]): string => `${lines.join("\n").trimEnd()}\n`;

/** Exact Hono `mergePath` route-join semantics (`("/", "*")` -> `"/*"`, `("api", "/")` -> `"/api"`, `("/api/", "/")` -> `"/api/"`). */
export function mergeHonoPath(prefix: string | undefined, epPath: string): string {
  const normEp = epPath.startsWith("/") ? epPath : `/${epPath}`;
  if (!prefix || prefix === "/") return normEp;
  const normPrefix = prefix.startsWith("/") ? prefix : `/${prefix}`;
  const endsWithSlash = normPrefix.endsWith("/");
  const cleanPrefix = endsWithSlash ? normPrefix.slice(0, -1) : normPrefix;
  if (epPath === "/") return endsWithSlash ? `${cleanPrefix}/` : cleanPrefix;
  if (epPath === "*") return `${cleanPrefix}/*`;
  return `${cleanPrefix}${normEp}`;
}

export type MdPageMember = Pick<ExtractedMember, "name" | "sig" | "summary"> & {
  kind?: string;
  markdown?: string;
};

export function renderMembersSectionMd(
  members: readonly MdPageMember[],
  heading = "Members",
  includeKind = false,
): string {
  if (members.length === 0) return "";
  const headers = includeKind
    ? ["Name", "Kind", "Signature", "Summary"]
    : ["Member", "Signature", "Summary"];
  const lines = [
    `## ${heading}`,
    "",
    mdTable(
      headers,
      members.map((m) => [
        code(m.name),
        ...(includeKind ? [m.kind ?? ""] : []),
        code(m.sig),
        shortSummary(m.summary),
      ]),
    ),
  ];
  for (const m of members) {
    const md = m.markdown?.trim() ?? "";
    if (md.length > m.summary.trim().length) {
      lines.push("", `### \`${m.name}\``, "", "```ts", m.sig, "```", "", md);
    }
  }
  return lines.join("\n");
}

export type MdNodePageInput = Omit<ExtractedNode, "slug" | "methods" | "uses"> & {
  pkg: string;
  area?: string;
  extraMeta?: readonly string[];
  tagsMd?: string;
  rawDecl?: string;
  relToRefRoot?: string;
  uses: ReadonlyArray<{ field: string; type: string; from?: string | null }>;
  methods: readonly MdPageMember[];
  includeMemberKind?: boolean;
};

export function renderNodePageMd(n: MdNodePageInput): string {
  const slotKeys = Object.keys(n.contributes);
  const meta = [
    `**Kind:** ${n.kind === "module" ? "Module" : "Component"}`,
    `**Package:** \`${n.pkg}\``,
    ...(n.area ? [`**Area:** \`${n.area}\``] : []),
    `**Source:** \`${n.file}:${n.line}\``,
    ...(n.extraMeta ?? []),
  ];
  const body = bodyOf(n.doc);
  return finish([
    `# \`${n.name}\``,
    "",
    meta.join(" · "),
    "",
    ...(body ? [body, ""] : []),
    ...(n.tagsMd ? [n.tagsMd, ""] : []),
    ...(n.rawDecl?.trim() ? ["## Declaration", "", "```ts", n.rawDecl.trim(), "```", ""] : []),
    ...section(
      "Dependencies (`@Use`)",
      mdTable(
        ["Field", "Interface", "From"],
        n.uses.map((u) => [code(u.field), code(u.type), optCode(u.from ?? undefined)]),
      ),
    ),
    ...section(
      "Provides (`@Provide`)",
      mdTable(
        ["Field", "Interface"],
        n.provides.map((p) => [code(p.field), code(p.type)]),
      ),
    ),
    ...section(
      "Bindings (`@Bind`)",
      mdTable(
        ["Field", "Contribution ID", "Type"],
        n.binds.map((b) => [code(b.field), code(b.id), code(b.type)]),
      ),
    ),
    ...(n.exports.length > 0 ? ["## Exports", "", n.exports.map(code).join(", "), ""] : []),
    ...(slotKeys.length > 0
      ? [
          "## Contributes",
          "",
          ...(n.relToRefRoot !== undefined
            ? [
                `Target slots: ${slotKeys.map((sk) => `[\`${sk}\`](${n.relToRefRoot}contributions.md#${slugOf(sk)})`).join(" · ")}`,
                "",
                "```json",
                JSON.stringify(n.contributes, null, 2),
                "```",
              ]
            : slotKeys.map((sk) => {
                const count = Array.isArray(n.contributes[sk]) ? n.contributes[sk].length : 1;
                return `- \`${sk}\` (${count} ${count === 1 ? "entry" : "entries"})`;
              })),
          "",
        ]
      : []),
    ...(n.methods.length > 0
      ? [
          renderMembersSectionMd(
            n.methods,
            n.includeMemberKind ? "Members" : "Methods",
            n.includeMemberKind,
          ),
          "",
        ]
      : []),
  ]);
}

export function renderIfacePageMd(
  it: Omit<ExtractedIface, "slug" | "members"> & {
    pkg: string;
    area?: string;
    tagsMd?: string;
    rawDecl?: string;
    members: readonly MdPageMember[];
    includeMemberKind?: boolean;
  },
): string {
  const body = bodyOf(it.doc);
  return finish([
    `# \`${it.name}\``,
    "",
    [
      "**Kind:** `@Interface`",
      `**Package:** \`${it.pkg}\``,
      ...(it.area ? [`**Area:** \`${it.area}\``] : []),
      `**Source:** \`${it.file}:${it.line}\``,
    ].join(" · "),
    "",
    ...(body ? [body, ""] : []),
    ...(it.tagsMd ? [it.tagsMd, ""] : []),
    ...(it.rawDecl?.trim() ? ["## Declaration", "", "```ts", it.rawDecl.trim(), "```", ""] : []),
    ...(it.members.length > 0
      ? [renderMembersSectionMd(it.members, "Members", it.includeMemberKind), ""]
      : []),
  ]);
}

export function renderHttpPageMd(g: Omit<ExtractedHttp, "slug"> & { pkg: string }): string {
  const body = bodyOf(g.doc);
  return finish([
    `# HTTP Routes: \`${g.cls}\``,
    "",
    `**Package:** \`${g.pkg}\` · **Source:** \`${g.file}:${g.line}\``,
    "",
    ...(body ? [body, ""] : []),
    ...section(
      "Mounts (`HttpModule.routes`)",
      mdTable(
        ["ID", "Prefix", "Auth", "Order", "Origin"],
        g.entries.map((e) => [
          code(e.id),
          code(e.prefix || "/"),
          code(e.auth || "—"),
          escCell(String(e.order ?? "—")),
          optCode(e.origin && e.origin !== "—" ? e.origin : undefined),
        ]),
      ),
    ),
    ...section(
      `Endpoints (${g.endpoints.length})`,
      mdTable(
        ["Method", "Path", "Auth", "Source"],
        g.endpoints.map((ep) => [
          code(ep.method),
          code(mergeHonoPath(ep.mountPrefix, ep.path)),
          optCode(ep.auth),
          code(`${ep.file ?? g.file}:${ep.line}`),
        ]),
      ),
    ),
  ]);
}

export function renderCliPageMd(
  c: Omit<ExtractedCli, "slug" | "options"> & {
    pkg: string;
    doc?: ParsedJsDoc;
    options: ReadonlyArray<{ flag: string; desc: string; required?: boolean; command?: string }>;
  },
): string {
  const body = bodyOf(c.doc);
  const hasCmd = c.options.some((o) => Boolean(o.command));
  const hasDesc = c.options.some((o) => o.desc.trim().length > 0);
  const headers = [
    "Flag",
    ...(hasCmd ? ["Command"] : []),
    "Required",
    ...(hasDesc ? ["Description"] : []),
  ];
  return finish([
    `# \`penguin ${c.name.split(".").join(" ")}\``,
    "",
    `**Package:** \`${c.pkg}\` · **Slot:** \`${c.slot}\` · **Source:** \`${c.file}:${c.line}\``,
    "",
    ...(c.brief ? [c.brief, ""] : []),
    ...(body && body !== c.brief ? [body, ""] : []),
    ...(c.subcommands.length > 0
      ? ["## Subcommands", "", ...c.subcommands.map((s) => `- \`penguin ${s}\``), ""]
      : []),
    ...section(
      "Options",
      mdTable(
        headers,
        c.options.map((o) => [
          code(o.flag),
          ...(hasCmd ? [optCode(o.command)] : []),
          o.required ? "yes" : "no",
          ...(hasDesc ? [escCell(o.desc)] : []),
        ]),
      ),
    ),
  ]);
}

/** The page of a plugin's docs that is written by hand, for the Agent that uses the plugin. */
export const GUIDE_FILE = "guide.md";

/** `guide`: the package has a `guide.md`, which `index.md` then names before the generated tables. */
export function renderPackageDocs(data: ExtractedPackageDocs, guide = false): Map<string, string> {
  const { pkg, pkgDesc, pSlug, card, modules, components, ifaces, http, cli, workbenches } = data;
  const { systemApps, sessionWorkbenches, slotContribs } = data;
  const emitted = new Map<string, string>();

  for (const n of [...modules, ...components]) {
    emitted.set(
      `${n.kind === "module" ? "modules" : "components"}/${n.slug}.md`,
      renderNodePageMd({ ...n, pkg }),
    );
  }
  for (const it of ifaces)
    emitted.set(`interfaces/${it.slug}.md`, renderIfacePageMd({ ...it, pkg }));
  for (const g of http) emitted.set(`apis/http/${g.slug}.md`, renderHttpPageMd({ ...g, pkg }));
  for (const c of cli) emitted.set(`apis/cli/${c.slug}.md`, renderCliPageMd({ ...c, pkg }));

  for (const wb of workbenches) {
    const wbBody = bodyOf(wb.doc);
    emitted.set(
      `workbenches/${wb.slug}.md`,
      finish([
        `# Workbench: ${wb.title} (\`${wb.name}\`)`,
        "",
        [
          `**Plugin:** \`${pkg}\``,
          ...(wb.version ? [`**Version:** \`${wb.version}\``] : []),
          `**Source:** \`${wb.relDir}\``,
          `**App Center:** ${wb.appCenter ? "yes" : "no"}`,
          ...(wb.onboarding ? ["**Onboarding:** yes"] : []),
        ].join(" · "),
        "",
        ...(wbBody ? [wbBody, ""] : []),
        ...section(
          "Session Tabs",
          mdTable(
            ["ID", "Key", "Title", "Renderer"],
            wb.tabs.map((t) => [code(t.id), code(t.key), escCell(t.title), code(t.renderer)]),
          ),
        ),
        ...section(
          "Declared Modules",
          mdTable(
            ["Module", "Requires", "Provides", "Contributes"],
            wb.modules.map((m) => [
              code(m.name),
              m.requires.map(code).join(", ") || "—",
              m.provides.map(code).join(", ") || "—",
              m.contributes.map(code).join(", ") || "—",
            ]),
          ),
        ),
      ]),
    );
  }

  const cardMeta = card
    ? [
        ...(typeof card.title === "string" ? [`**Title:** ${card.title}`] : []),
        ...(typeof card.category === "string" ? [`**Category:** \`${card.category}\``] : []),
      ]
    : [];
  const lead =
    pkgDesc || (typeof card?.shortDescription === "string" ? card.shortDescription.trim() : "");
  const slotKeys = Object.keys(slotContribs).sort();
  const relFromPlugin = (p: string) => `./${p.slice(`plugins/${pSlug}/`.length)}`;
  const tables: Array<[string, string[], string[][]]> = [
    [
      "Workbenches",
      ["Workbench", "Title", "Version", "App Center", "Tabs", "Summary"],
      workbenches.map((wb) => [
        `[${code(wb.name)}](./workbenches/${wb.slug}.md)`,
        escCell(wb.title),
        optCode(wb.version),
        wb.appCenter ? "yes" : "no",
        String(wb.tabs.length),
        shortSummary(wb.doc.summary),
      ]),
    ],
    [
      "Modules",
      ["Module", "Source", "Summary"],
      modules.map((m) => [
        `[${code(m.name)}](./modules/${m.slug}.md)`,
        code(`${m.file}:${m.line}`),
        shortSummary(m.doc.summary),
      ]),
    ],
    [
      "Components",
      ["Component", "Source", "Contributes"],
      components.map((c) => [
        `[${code(c.name)}](./components/${c.slug}.md)`,
        code(`${c.file}:${c.line}`),
        Object.keys(c.contributes).map(code).join(", ") || "—",
      ]),
    ],
    [
      "Interfaces",
      ["Interface", "Members", "Summary"],
      ifaces.map((it) => [
        `[${code(it.name)}](./interfaces/${it.slug}.md)`,
        String(it.members.length),
        shortSummary(it.doc.summary),
      ]),
    ],
    [
      "HTTP APIs",
      ["Route Group", "Prefixes", "Endpoints"],
      http.map((g) => [
        `[${code(g.cls)}](./apis/http/${g.slug}.md)`,
        g.entries.map((e) => code(e.prefix || "/")).join(", ") || "—",
        String(g.endpoints.length),
      ]),
    ],
    [
      "CLI Commands",
      ["Command", "Summary"],
      cli.map((c) => [
        `[\`penguin ${escCell(c.name.split(".").join(" "))}\`](./apis/cli/${c.slug}.md)`,
        shortSummary(c.brief),
      ]),
    ],
    [
      "System Apps",
      ["Key", "Title", "Route", "Visibility", "Module"],
      systemApps.map((a) => [
        code(a.key),
        escCell(a.title),
        optCode(a.path),
        a.admin ? "admin" : "everyone",
        `[${code(a.moduleName)}](${relFromPlugin(a.relPath)})`,
      ]),
    ],
    [
      "Session Workbenches (Dock Panels)",
      ["Kind", "Title", "App Center Directory", "Module"],
      sessionWorkbenches.map((d) => [
        code(d.kind),
        escCell(d.title),
        d.appCenterDirectory ? "yes" : "no",
        `[${code(d.moduleName)}](${relFromPlugin(d.relPath)})`,
      ]),
    ],
  ];
  emitted.set(
    "index.md",
    finish([
      `# Plugin: \`${pkg}\``,
      "",
      ...(cardMeta.length > 0 ? [cardMeta.join(" · "), ""] : []),
      ...(lead ? [lead, ""] : []),
      ...(guide
        ? [
            `Read [the guide](./${GUIDE_FILE}) first: when to use this plugin, how, its limits and how to extend it.`,
            "",
          ]
        : []),
      ...tables.flatMap(([h, cols, rows]) => section(h, mdTable(cols, rows))),
      ...(slotKeys.length > 0
        ? [
            "## Slot Contributions",
            "",
            ...slotKeys.map(
              (sk) =>
                `- \`${sk}\`: ${(slotContribs[sk] ?? []).map((x) => `\`${x.name}\` (${x.count})`).join(", ")}`,
            ),
            "",
          ]
        : []),
    ]),
  );

  const pluginIndex: MdPluginIndex = {
    version: 1,
    pkg,
    slug: pSlug,
    componentCount: components.length,
    modules: modules.map((m) => ({
      name: m.name,
      pkg,
      area: "plugin",
      summary: shortSummary(m.doc.summary),
      relPath: `plugins/${pSlug}/modules/${m.slug}.md`,
    })),
    ifaces: ifaces.map((it) => ({
      name: it.name,
      pkg,
      area: "plugin",
      memberCount: it.members.length,
      summary: shortSummary(it.doc.summary),
      relPath: `plugins/${pSlug}/interfaces/${it.slug}.md`,
    })),
    http: http.map((g) => ({
      cls: g.cls,
      pkg,
      prefixes: g.entries.map((e) => e.prefix || "/"),
      endpointCount: g.endpoints.length,
      summary: shortSummary(g.doc.summary),
      relPath: `plugins/${pSlug}/apis/http/${g.slug}.md`,
    })),
    cli: cli.map((c) => ({
      name: c.name,
      pkg,
      subcommandCount: c.subcommands.length,
      brief: shortSummary(c.brief),
      relPath: `plugins/${pSlug}/apis/cli/${c.slug}.md`,
    })),
    workbenches: workbenches.map((wb) => ({
      name: wb.name,
      pkg,
      title: wb.title,
      version: wb.version,
      appCenter: wb.appCenter,
      tabCount: wb.tabs.length,
      summary: shortSummary(wb.doc.summary),
      relPath: `plugins/${pSlug}/workbenches/${wb.slug}.md`,
    })),
    systemApps,
    sessionWorkbenches,
    slotContribs,
  };
  emitted.set("plugin-index.json", `${JSON.stringify(pluginIndex, null, 2)}\n`);
  return emitted;
}
