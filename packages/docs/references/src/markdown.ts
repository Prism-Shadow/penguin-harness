import {
  extractWebAppSurfaces,
  shortSummary,
} from "@prismshadow/penguin-library-toolchain/docs-schema";
import type {
  MdBaseIndex,
  MdSlotContributorSummary,
  MdSlotSummary,
} from "@prismshadow/penguin-library-toolchain/docs-schema";
import type { AreaKind, ComponentRecord, ExtractedData, ModuleRecord } from "./types.js";
import { slugOf } from "./jsdoc.js";
import {
  renderCliMd,
  renderHttpMd,
  renderIfaceMd,
  renderKernelIndexMd,
  renderKernelSymbolMd,
  renderModuleWithChildrenMd,
  renderNodeCommonMd,
} from "./markdown-pages.js";

export interface RenderedMarkdownBundle {
  baseFiles: Map<string, string>;
  baseIndex: MdBaseIndex;
}

/** Render base platform Markdown docs (kernel, core, library, server, cli, ui, and slot registry). Plugins generate and contribute their own docs via `penguin-kit docs` (`pek docs`). */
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

  const { systemApps: baseSystemApps, sessionWorkbenches: baseSessionWorkbenches } =
    extractWebAppSurfaces(
      [...baseModules, ...baseComponents].map((n) => ({
        name: n.name,
        pkg: n.pkg,
        summary: n.doc.summary,
        relPath: nodeRefPath.get(n) ?? "",
        contributes: n.contributes,
      })),
    );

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
