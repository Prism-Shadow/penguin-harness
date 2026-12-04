import { escCell, mdTable, shortSummary, slugOf } from "../docs-schema.js";
import type { MdPluginIndex } from "../docs-schema.js";
import type { ExtractedNode, ExtractedPackageDocs } from "./types.js";

function mergeHonoPath(prefix: string | undefined, epPath: string): string {
  const pre = (prefix ?? "").replace(/\/+$/, "");
  if (!pre) return epPath || "/";
  if (!epPath || epPath === "/") return pre || "/";
  return epPath.startsWith("/") ? `${pre}${epPath}` : `${pre}/${epPath}`;
}

function section(heading: string, body: string): string[] {
  return body ? [`## ${heading}`, "", body, ""] : [];
}

function renderNodeMd(node: ExtractedNode, pkg: string): string {
  const contribEntries = Object.entries(node.contributes);
  const lines = [
    `# \`${node.name}\``,
    "",
    `**Kind:** ${node.kind === "module" ? "Module" : "Component"} · **Package:** \`${pkg}\` · **Source:** \`${node.file}:${node.line}\``,
    "",
    ...(node.doc.markdown
      ? [node.doc.markdown, ""]
      : node.doc.summary
        ? [node.doc.summary, ""]
        : []),
    ...section(
      "Provides",
      mdTable(
        ["Field", "Interface"],
        node.provides.map((p) => [`\`${escCell(p.field)}\``, `\`${escCell(p.type)}\``]),
      ),
    ),
    ...section(
      "Uses",
      mdTable(
        ["Field", "Interface", "From"],
        node.uses.map((u) => [
          `\`${escCell(u.field)}\``,
          `\`${escCell(u.type)}\``,
          u.from ? `\`${escCell(u.from)}\`` : "—",
        ]),
      ),
    ),
    ...section(
      "Binds",
      mdTable(
        ["Field", "Contribution ID", "Type"],
        node.binds.map((b) => [
          `\`${escCell(b.field)}\``,
          `\`${escCell(b.id)}\``,
          `\`${escCell(b.type)}\``,
        ]),
      ),
    ),
    ...(node.exports.length > 0
      ? ["## Exports", "", node.exports.map((e) => `\`${e}\``).join(", "), ""]
      : []),
    ...(contribEntries.length > 0
      ? [
          "## Contributes",
          "",
          ...contribEntries.map(([slot, list]) => {
            const count = Array.isArray(list) ? list.length : 1;
            return `- [\`${slot}\`](../../../contributions.md#${slugOf(slot)}) (${count} ${count === 1 ? "entry" : "entries"})`;
          }),
          "",
        ]
      : []),
    ...section(
      "Methods",
      mdTable(
        ["Member", "Signature", "Summary"],
        node.methods.map((m) => [
          `\`${escCell(m.name)}\``,
          `\`${escCell(m.sig)}\``,
          escCell(m.summary),
        ]),
      ),
    ),
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}

export function renderPackageDocs(data: ExtractedPackageDocs): Map<string, string> {
  const {
    pkg,
    pkgDesc,
    pSlug,
    card,
    modules,
    components,
    ifaces,
    http,
    cli,
    workbenches,
    systemApps,
    sessionWorkbenches,
    slotContribs,
  } = data;

  const emitted = new Map<string, string>();
  for (const m of modules) emitted.set(`modules/${m.slug}.md`, renderNodeMd(m, pkg));
  for (const c of components) emitted.set(`components/${c.slug}.md`, renderNodeMd(c, pkg));

  for (const it of ifaces) {
    const lines = [
      `# \`${it.name}\``,
      "",
      `**Kind:** Interface · **Package:** \`${pkg}\` · **Source:** \`${it.file}:${it.line}\``,
      "",
      ...(it.doc.markdown ? [it.doc.markdown, ""] : it.doc.summary ? [it.doc.summary, ""] : []),
      ...section(
        "Members",
        mdTable(
          ["Member", "Signature", "Summary"],
          it.members.map((m) => [
            `\`${escCell(m.name)}\``,
            `\`${escCell(m.sig)}\``,
            escCell(m.summary),
          ]),
        ),
      ),
    ];
    emitted.set(`interfaces/${it.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  for (const g of http) {
    const lines = [
      `# HTTP Routes: \`${g.cls}\``,
      "",
      `**Package:** \`${pkg}\` · **Source:** \`${g.file}:${g.line}\``,
      "",
      ...(g.doc.markdown ? [g.doc.markdown, ""] : g.doc.summary ? [g.doc.summary, ""] : []),
      ...section(
        "Mount Entries",
        mdTable(
          ["ID", "Prefix", "Auth", "Order", "Origin"],
          g.entries.map((e) => [
            `\`${escCell(e.id)}\``,
            `\`${escCell(e.prefix || "/")}\``,
            `\`${escCell(e.auth)}\``,
            `\`${e.order}\``,
            `\`${escCell(e.origin)}\``,
          ]),
        ),
      ),
      ...section(
        `Endpoints (${g.endpoints.length})`,
        mdTable(
          ["Method", "Path", "Auth", "Source"],
          g.endpoints.map((ep) => [
            `\`${ep.method}\``,
            `\`${escCell(mergeHonoPath(ep.mountPrefix, ep.path))}\``,
            `\`${escCell(ep.auth ?? "default")}\``,
            `\`${escCell(ep.file ?? g.file)}:${ep.line}\``,
          ]),
        ),
      ),
    ];
    emitted.set(`apis/http/${g.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  for (const c of cli) {
    const hasOptDesc = c.options.some((o) => o.desc.trim().length > 0);
    const lines = [
      `# \`penguin ${c.name.split(".").join(" ")}\``,
      "",
      `**Package:** \`${pkg}\` · **Slot:** \`${c.slot}\` · **Source:** \`${c.file}:${c.line}\``,
      "",
      ...(c.brief ? [c.brief, ""] : []),
      ...(c.subcommands.length > 0
        ? ["## Subcommands", "", ...c.subcommands.map((s) => `- \`penguin ${s}\``), ""]
        : []),
      ...section(
        "Options",
        mdTable(
          hasOptDesc ? ["Flag", "Required", "Description"] : ["Flag", "Required"],
          c.options.map((o) => [
            `\`${escCell(o.flag)}\``,
            o.required ? "yes" : "no",
            ...(hasOptDesc ? [escCell(o.desc)] : []),
          ]),
        ),
      ),
    ];
    emitted.set(`apis/cli/${c.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
  }

  for (const wb of workbenches) {
    const meta = [
      `**Plugin:** \`${pkg}\``,
      ...(wb.version ? [`**Version:** \`${wb.version}\``] : []),
      `**Source:** \`${wb.relDir}\``,
      `**App Center:** ${wb.appCenter ? "yes" : "no"}`,
      ...(wb.onboarding ? ["**Onboarding:** yes"] : []),
    ];
    const lines = [
      `# Workbench: ${wb.title} (\`${wb.name}\`)`,
      "",
      meta.join(" · "),
      "",
      ...(wb.doc.markdown ? [wb.doc.markdown, ""] : wb.doc.summary ? [wb.doc.summary, ""] : []),
      ...section(
        "Session Tabs",
        mdTable(
          ["ID", "Key", "Title", "Renderer"],
          wb.tabs.map((t) => [
            `\`${escCell(t.id)}\``,
            `\`${escCell(t.key)}\``,
            escCell(t.title),
            `\`${escCell(t.renderer)}\``,
          ]),
        ),
      ),
      ...section(
        "Declared Modules",
        mdTable(
          ["Module", "Requires", "Provides", "Contributes"],
          wb.modules.map((m) => [
            `\`${escCell(m.name)}\``,
            m.requires.map((r) => `\`${escCell(r)}\``).join(", ") || "—",
            m.provides.map((p) => `\`${escCell(p)}\``).join(", ") || "—",
            m.contributes.map((s) => `\`${escCell(s)}\``).join(", ") || "—",
          ]),
        ),
      ),
    ];
    emitted.set(`workbenches/${wb.slug}.md`, `${lines.join("\n").trimEnd()}\n`);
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
  const overview = [
    `# Plugin: \`${pkg}\``,
    "",
    ...(cardMeta.length > 0 ? [cardMeta.join(" · "), ""] : []),
    ...(lead ? [lead, ""] : []),
    ...section(
      "Workbenches",
      mdTable(
        ["Workbench", "Title", "Version", "App Center", "Tabs", "Summary"],
        workbenches.map((wb) => [
          `[\`${escCell(wb.name)}\`](./workbenches/${wb.slug}.md)`,
          escCell(wb.title),
          wb.version ? `\`${escCell(wb.version)}\`` : "—",
          wb.appCenter ? "yes" : "no",
          String(wb.tabs.length),
          shortSummary(wb.doc.summary),
        ]),
      ),
    ),
    ...section(
      "Modules",
      mdTable(
        ["Module", "Source", "Summary"],
        modules.map((m) => [
          `[\`${escCell(m.name)}\`](./modules/${m.slug}.md)`,
          `\`${escCell(m.file)}:${m.line}\``,
          shortSummary(m.doc.summary),
        ]),
      ),
    ),
    ...section(
      "Components",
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
    ),
    ...section(
      "Interfaces",
      mdTable(
        ["Interface", "Members", "Summary"],
        ifaces.map((it) => [
          `[\`${escCell(it.name)}\`](./interfaces/${it.slug}.md)`,
          String(it.members.length),
          shortSummary(it.doc.summary),
        ]),
      ),
    ),
    ...section(
      "HTTP APIs",
      mdTable(
        ["Route Group", "Prefixes", "Endpoints"],
        http.map((g) => [
          `[\`${escCell(g.cls)}\`](./apis/http/${g.slug}.md)`,
          g.entries.map((e) => `\`${e.prefix || "/"}\``).join(", ") || "—",
          String(g.endpoints.length),
        ]),
      ),
    ),
    ...section(
      "CLI Commands",
      mdTable(
        ["Command", "Summary"],
        cli.map((c) => [
          `[\`penguin ${escCell(c.name.split(".").join(" "))}\`](./apis/cli/${c.slug}.md)`,
          shortSummary(c.brief),
        ]),
      ),
    ),
    ...section(
      "System Apps",
      mdTable(
        ["Key", "Title", "Route", "Visibility", "Module"],
        systemApps.map((a) => [
          `\`${escCell(a.key)}\``,
          escCell(a.title),
          a.path ? `\`${escCell(a.path)}\`` : "—",
          a.admin ? "admin" : "everyone",
          `[\`${escCell(a.moduleName)}\`](./${a.relPath.slice(`plugins/${pSlug}/`.length)})`,
        ]),
      ),
    ),
    ...section(
      "Session Workbenches (Dock Panels)",
      mdTable(
        ["Kind", "Title", "App Center Directory", "Module"],
        sessionWorkbenches.map((d) => [
          `\`${escCell(d.kind)}\``,
          escCell(d.title),
          d.appCenterDirectory ? "yes" : "no",
          `[\`${escCell(d.moduleName)}\`](./${d.relPath.slice(`plugins/${pSlug}/`.length)})`,
        ]),
      ),
    ),
    ...(slotKeys.length > 0
      ? [
          "## Slot Contributions",
          "",
          ...slotKeys.map(
            (sk) =>
              `- [\`${sk}\`](../../contributions.md#${slugOf(sk)}): ${(slotContribs[sk] ?? [])
                .map((x) => `\`${x.name}\` (${x.count})`)
                .join(", ")}`,
          ),
          "",
        ]
      : []),
  ];
  emitted.set("index.md", `${overview.join("\n").trimEnd()}\n`);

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
