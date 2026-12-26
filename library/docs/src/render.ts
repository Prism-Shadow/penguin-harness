import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import { escCell, mdTable } from "@prismshadow/penguin-library-toolchain/docs-schema";
import type {
  BundleMeta,
  MdBaseIndex,
  MdGuidePageEntry,
  MdGuidesNav,
  MdPluginIndex,
} from "@prismshadow/penguin-library-toolchain/docs-schema";
import type { ActivePluginRecord, CustomWorkbenchRecord } from "./types.js";

export function renderActiveStatusSection(rec: ActivePluginRecord): string {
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

export function renderMinimalPluginOverview(rec: ActivePluginRecord): {
  index: MdPluginIndex;
  markdown: string;
} {
  const relPath = `plugins/${rec.slug}/index.md`;
  const moduleNames: string[] = [];
  const walk = (d: ModuleDef) => {
    moduleNames.push(d.manifest.name);
    for (const ch of d.children ?? []) walk(ch);
  };
  for (const d of [...(rec.loaded?.modules ?? []), ...(rec.loaded?.replaces ?? [])]) walk(d);

  const meta = [
    ...(rec.title ? [`**Title:** ${rec.title}`] : []),
    ...(rec.version ? [`**Version:** \`${rec.version}\``] : []),
    ...(rec.library?.category ? [`**Category:** \`${rec.library.category}\``] : []),
  ];
  const lines = [
    `# Plugin: \`${rec.packageName}\``,
    "",
    ...(meta.length > 0 ? [meta.join(" · "), ""] : []),
    ...(rec.description ? [rec.description, ""] : []),
    ...(moduleNames.length > 0
      ? ["## Runtime Modules", "", ...moduleNames.map((n) => `- \`${n}\``), ""]
      : []),
    ...(rec.library?.skills.length
      ? [
          "## Skills",
          "",
          ...rec.library.skills.map(
            (s) => `- \`${s.name}\`${s.description ? ` — ${s.description}` : ""}`,
          ),
          "",
        ]
      : []),
    ...(rec.library?.workbenches?.length
      ? [
          "## Workbenches",
          "",
          ...rec.library.workbenches.map(
            (w) => `- \`${w.name}\`${w.version ? ` (v${w.version})` : ""}`,
          ),
          "",
        ]
      : []),
    ...(rec.library?.mcpServers.length
      ? ["## MCP Servers", "", ...rec.library.mcpServers.map((s) => `- \`${s.name}\``), ""]
      : []),
    renderActiveStatusSection(rec).trimEnd(),
    "",
  ];
  return {
    markdown: `${lines.join("\n").trimEnd()}\n`,
    index: {
      version: 1,
      pkg: rec.packageName,
      slug: rec.slug,
      componentCount: 0,
      modules: moduleNames.map((name) => ({
        name,
        pkg: rec.packageName,
        area: "plugin",
        summary: rec.description,
        relPath,
      })),
      ifaces: [],
      http: [],
      cli: [],
      slotContribs: {},
    },
  };
}

export function renderDynamicIndexes(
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
