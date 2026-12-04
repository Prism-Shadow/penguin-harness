import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrontmatter } from "@prismshadow/penguin-ui/site-text";
import { DOCS_NAV } from "../../src/lib/nav.js";
import { extractAll } from "./extract/index.js";
import {
  escapeMdCell,
  pluginSlugOf,
  renderMarkdownBundle,
  type MdBaseIndex,
  type MdGuidePageEntry,
  type MdGuidesNav,
  type MdPluginIndex,
} from "./markdown.js";
import { slugOf } from "./jsdoc.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REFS_ROOT = path.resolve(HERE, "..");
const DOCS_PKG_ROOT = path.resolve(REFS_ROOT, "..");
const DEFAULT_REPO = process.env.PENGUIN_REFS_REPO || path.resolve(REFS_ROOT, "../../..");
const DEFAULT_BUNDLE_OUT =
  process.env.PENGUIN_DOCS_BUNDLE_OUT || path.join(REFS_ROOT, "dist", "docs-bundle");

const SECTION_LABELS: Record<string, { en: string; zh: string }> = {
  start: { en: "Getting Started", zh: "开始使用" },
  guides: { en: "Guides", zh: "使用指南" },
  advanced: { en: "Advanced", zh: "进阶" },
  design: { en: "Design", zh: "设计" },
  reference: { en: "Reference", zh: "参考" },
};

function writeAtomic(filePath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // best effort cleanup
    }
    throw err;
  }
}

function readGuideMeta(
  contentDir: string,
  slug: string,
): {
  titleEn: string;
  titleZh: string;
  descriptionEn: string;
  descriptionZh: string;
} {
  const readOne = (lang: "en" | "zh") => {
    const file = path.join(contentDir, `${slug}.${lang}.md`);
    if (!fs.existsSync(file)) return { title: "", description: "" };
    const { meta } = parseFrontmatter(fs.readFileSync(file, "utf8"));
    return { title: meta.title ?? "", description: meta.description ?? "" };
  };
  const en = readOne("en");
  const zh = readOne("zh");
  return {
    titleEn: en.title || zh.title || slug,
    titleZh: zh.title || en.title || slug,
    descriptionEn: en.description || zh.description,
    descriptionZh: zh.description || en.description,
  };
}

function buildGuidesNav(contentDir: string): MdGuidesNav {
  return {
    version: 1,
    sections: DOCS_NAV.map((section) => {
      const label = SECTION_LABELS[section.id] ?? { en: section.id, zh: section.id };
      const pages: MdGuidePageEntry[] = section.pages.map((p) => {
        const meta = readGuideMeta(contentDir, p.slug);
        const children = p.children?.map((childSlug) => ({
          slug: childSlug,
          ...readGuideMeta(contentDir, childSlug),
        }));
        return {
          slug: p.slug,
          ...meta,
          ...(children && children.length > 0 ? { children } : {}),
        };
      });
      return {
        id: section.id,
        titleEn: label.en,
        titleZh: label.zh,
        pages,
      };
    }),
  };
}

/** Build the portable `docs-bundle/` directory containing guides, base reference Markdown, and per-plugin reference Markdown. */
export function buildDocsBundle(options: { repo?: string; bundleOut?: string } = {}): {
  bundleOut: string;
  hash: string;
  baseFileCount: number;
  pluginCount: number;
  guideFileCount: number;
} {
  const repo = path.resolve(options.repo ?? DEFAULT_REPO);
  const bundleOut = path.resolve(options.bundleOut ?? DEFAULT_BUNDLE_OUT);
  const contentDir = path.join(DOCS_PKG_ROOT, "content");

  const data = extractAll(repo);
  const rendered = renderMarkdownBundle(data);
  const guidesNav = buildGuidesNav(contentDir);

  const stageDir = `${bundleOut}.stage.${process.pid}.${randomBytes(4).toString("hex")}`;
  fs.mkdirSync(stageDir, { recursive: true });
  const hasher = createHash("sha256");

  const emitFile = (rel: string, content: string | Buffer): void => {
    const dest = path.join(stageDir, ...rel.split("/"));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
    hasher.update(rel);
    hasher.update("\0");
    hasher.update(content);
    hasher.update("\0");
  };

  try {
    // 1. Guides
    let guideFileCount = 0;
    emitFile("guides/nav.json", `${JSON.stringify(guidesNav, null, 2)}\n`);
    if (fs.existsSync(contentDir)) {
      const guideFiles = fs
        .readdirSync(contentDir)
        .filter((f) => f.endsWith(".md"))
        .sort();
      for (const file of guideFiles) {
        emitFile(`guides/${file}`, fs.readFileSync(path.join(contentDir, file)));
        guideFileCount++;
      }
    }

    // 2. Base reference Markdown + index
    emitFile("reference/base-index.json", `${JSON.stringify(rendered.baseIndex, null, 2)}\n`);
    for (const rel of [...rendered.baseFiles.keys()].sort()) {
      emitFile(`reference/base/${rel}`, rendered.baseFiles.get(rel)!);
    }

    // 3. Per-plugin reference Markdown + plugin index
    for (const slug of [...rendered.plugins.keys()].sort()) {
      const entry = rendered.plugins.get(slug)!;
      emitFile(
        `reference/plugins/${slug}/plugin-index.json`,
        `${JSON.stringify(entry.index, null, 2)}\n`,
      );
      for (const rel of [...entry.files.keys()].sort()) {
        emitFile(`reference/plugins/${slug}/${rel}`, entry.files.get(rel)!);
      }
    }

    const hash = hasher.digest("hex").slice(0, 16);
    const meta = {
      version: 1,
      gitSha: data.git.sha,
      shortDate: data.git.shortDate,
      hash,
      counts: {
        guides: guideFileCount,
        kernel: rendered.baseIndex.kernelCount,
        baseModules: rendered.baseIndex.modules.length,
        baseIfaces: rendered.baseIndex.ifaces.length,
        baseHttp: rendered.baseIndex.http.length,
        baseCli: rendered.baseIndex.cli.length,
        slots: rendered.baseIndex.slots.length,
        plugins: rendered.plugins.size,
      },
    };
    fs.writeFileSync(path.join(stageDir, "bundle-meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

    fs.rmSync(bundleOut, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(bundleOut), { recursive: true });
    fs.renameSync(stageDir, bundleOut);

    return {
      bundleOut,
      hash,
      baseFileCount: rendered.baseFiles.size,
      pluginCount: rendered.plugins.size,
      guideFileCount,
    };
  } catch (err) {
    fs.rmSync(stageDir, { recursive: true, force: true });
    throw err;
  }
}

/** Materialize a standalone `$PENGUIN_HOME/docs` tree directly from a built `docs-bundle/` (used by CLI `--out`). */
export function materializeFromBundle(options: {
  bundleDir: string;
  outDir: string;
  activePluginSlugs?: string[] | "all";
}): { fileCount: number; pluginCount: number } {
  const { bundleDir, outDir } = options;
  const meta = JSON.parse(fs.readFileSync(path.join(bundleDir, "bundle-meta.json"), "utf8")) as {
    hash: string;
    gitSha: string;
    shortDate: string;
  };
  const guidesNav = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "guides", "nav.json"), "utf8"),
  ) as MdGuidesNav;
  const baseIndex = JSON.parse(
    fs.readFileSync(path.join(bundleDir, "reference", "base-index.json"), "utf8"),
  ) as MdBaseIndex;

  const pluginsDir = path.join(bundleDir, "reference", "plugins");
  const availableSlugs = fs.existsSync(pluginsDir)
    ? fs
        .readdirSync(pluginsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];
  const selectedSlugs =
    options.activePluginSlugs === "all" || options.activePluginSlugs === undefined
      ? availableSlugs
      : options.activePluginSlugs
          .map((s) => (s.includes("/") ? pluginSlugOf(s) : s))
          .filter((s) => availableSlugs.includes(s))
          .sort();

  const pluginIndices: MdPluginIndex[] = [];
  const written = new Set<string>();
  const writeRel = (rel: string, content: string | Buffer): void => {
    written.add(rel);
    writeAtomic(path.join(outDir, ...rel.split("/")), content);
  };

  // Copy guides
  const guidesDir = path.join(bundleDir, "guides");
  for (const file of fs
    .readdirSync(guidesDir)
    .filter((f) => f.endsWith(".md"))
    .sort()) {
    writeRel(`guides/${file}`, fs.readFileSync(path.join(guidesDir, file)));
  }

  // Copy base reference files
  const baseDir = path.join(bundleDir, "reference", "base");
  for (const entry of fs.readdirSync(baseDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    const rel = path.relative(baseDir, abs).split(path.sep).join("/");
    writeRel(`reference/${rel}`, fs.readFileSync(abs));
  }

  // Copy selected plugin reference files
  for (const slug of selectedSlugs) {
    const pDir = path.join(pluginsDir, slug);
    const pIndex = JSON.parse(
      fs.readFileSync(path.join(pDir, "plugin-index.json"), "utf8"),
    ) as MdPluginIndex;
    pluginIndices.push(pIndex);
    for (const entry of fs.readdirSync(pDir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.name === "plugin-index.json") continue;
      const abs = path.join(entry.parentPath, entry.name);
      const rel = path.relative(pDir, abs).split(path.sep).join("/");
      writeRel(`reference/plugins/${slug}/${rel}`, fs.readFileSync(abs));
    }
  }

  // Render dynamic index pages
  writeRel("guides/index.md", renderGuidesIndex(guidesNav));
  writeRel("reference/modules/index.md", renderModulesIndex(baseIndex, pluginIndices));
  writeRel("reference/interfaces/index.md", renderInterfacesIndex(baseIndex, pluginIndices));
  writeRel("reference/apis/index.md", renderApisIndex(baseIndex, pluginIndices));
  writeRel("reference/contributions.md", renderContributionsIndex(baseIndex, pluginIndices));
  writeRel("reference/plugins/index.md", renderPluginsIndex(pluginIndices));
  writeRel("reference/index.md", renderReferenceIndex(baseIndex, pluginIndices));
  writeRel("index.md", renderRootIndex(guidesNav, baseIndex, pluginIndices, meta));

  const marker = {
    version: 1,
    bundleHash: meta.hash,
    activePlugins: pluginIndices.map((p) => p.pkg),
    files: [...written].sort(),
  };
  writeAtomic(
    path.join(outDir, ".penguin-docs-managed.json"),
    `${JSON.stringify(marker, null, 2)}\n`,
  );

  return { fileCount: written.size, pluginCount: pluginIndices.length };
}

function renderGuidesIndex(nav: MdGuidesNav): string {
  const lines = ["# PenguinHarness Guides", ""];
  for (const sec of nav.sections) {
    lines.push(`## ${sec.titleEn} / ${sec.titleZh}`, "");
    lines.push("| Page | English | 中文 | Description |");
    lines.push("| --- | --- | --- | --- |");
    const pushPage = (p: MdGuidePageEntry, indent: string) => {
      lines.push(
        `| ${indent}${escapeMdCell(p.titleEn)} | [en](./${p.slug}.en.md) | [zh](./${p.slug}.zh.md) | ${escapeMdCell(p.descriptionEn)} |`,
      );
      for (const ch of p.children ?? []) pushPage(ch, "↳ ");
    };
    for (const p of sec.pages) pushPage(p, "");
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderModulesIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const all = [...base.modules, ...plugins.flatMap((p) => p.modules)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const lines = ["# Modules Reference", "", `Total active modules: **${all.length}**`, ""];
  lines.push("| Module | Area | Package | Summary |");
  lines.push("| --- | --- | --- | --- |");
  for (const m of all) {
    lines.push(
      `| [\`${escapeMdCell(m.name)}\`](../${m.relPath}) | \`${m.area}\` | \`${escapeMdCell(m.pkg)}\` | ${escapeMdCell(m.summary)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderInterfacesIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const all = [...base.ifaces, ...plugins.flatMap((p) => p.ifaces)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const lines = ["# Interfaces Reference", "", `Total active interfaces: **${all.length}**`, ""];
  lines.push("| Interface | Area | Package | Members | Summary |");
  lines.push("| --- | --- | --- | --- | --- |");
  for (const it of all) {
    lines.push(
      `| [\`${escapeMdCell(it.name)}\`](../${it.relPath}) | \`${it.area}\` | \`${escapeMdCell(it.pkg)}\` | ${it.memberCount} | ${escapeMdCell(it.summary)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderApisIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const http = [...base.http, ...plugins.flatMap((p) => p.http)].sort((a, b) =>
    a.cls.localeCompare(b.cls),
  );
  const cli = [...base.cli, ...plugins.flatMap((p) => p.cli)].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const lines = [
    "# External APIs Reference (HTTP & CLI)",
    "",
    `HTTP route groups: **${http.length}** · CLI commands: **${cli.length}**`,
    "",
    "## HTTP Route Groups",
    "",
    "| Route Group | Package | Prefixes | Endpoints | Summary |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const h of http) {
    const prefixes = h.prefixes.map((p) => `\`${p}\``).join(", ") || "—";
    lines.push(
      `| [\`${escapeMdCell(h.cls)}\`](../${h.relPath}) | \`${escapeMdCell(h.pkg)}\` | ${escapeMdCell(prefixes)} | ${h.endpointCount} | ${escapeMdCell(h.summary)} |`,
    );
  }
  lines.push(
    "",
    "## CLI Commands",
    "",
    "| Command | Package | Subcommands | Summary |",
    "| --- | --- | --- | --- |",
  );
  for (const c of cli) {
    lines.push(
      `| [\`penguin ${escapeMdCell(c.name)}\`](../${c.relPath}) | \`${escapeMdCell(c.pkg)}\` | ${c.subcommandCount} | ${escapeMdCell(c.brief)} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderContributionsIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const lines = ["# Contribution Slots", "", `Total slots: **${base.slots.length}**`, ""];
  for (const slot of base.slots) {
    const pluginContribs = plugins.flatMap((p) => p.slotContribs[slot.key] ?? []);
    const allContribs = [...slot.contributors, ...pluginContribs];
    lines.push(`<a id="${slugOf(slot.key)}"></a>`, `## \`${slot.key}\``, "");
    lines.push(
      `**Host:** \`${slot.host}\` · **Package:** \`${slot.pkg}\` · **Source:** \`${slot.file}:${slot.line}\``,
      "",
    );
    if (slot.summary) lines.push(slot.summary, "");
    lines.push(`- **Data type:** \`${slot.data}\``);
    if (slot.code) lines.push(`- **Bound code type:** \`${slot.code}\``);
    if (allContribs.length > 0) {
      lines.push(
        `- **Active contributors (${allContribs.length}):** ${allContribs
          .map((c) => (c.relPath ? `[\`${c.name}\`](./${c.relPath})` : `\`${c.name}\``))
          .join(", ")}`,
      );
    } else {
      lines.push("- **Active contributors:** none");
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function renderPluginsIndex(plugins: readonly MdPluginIndex[]): string {
  const lines = ["# Active Plugins", "", `Active plugins: **${plugins.length}**`, ""];
  if (plugins.length === 0) {
    lines.push("_No plugins are currently active._", "");
    return `${lines.join("\n").trimEnd()}\n`;
  }
  lines.push("| Plugin | Modules | Components | Interfaces | HTTP | CLI |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const p of plugins) {
    lines.push(
      `| [\`${escapeMdCell(p.pkg)}\`](./${p.slug}/index.md) | ${p.modules.length} | ${p.componentCount} | ${p.ifaces.length} | ${p.http.length} | ${p.cli.length} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderReferenceIndex(base: MdBaseIndex, plugins: readonly MdPluginIndex[]): string {
  const modCount = base.modules.length + plugins.reduce((n, p) => n + p.modules.length, 0);
  const ifaceCount = base.ifaces.length + plugins.reduce((n, p) => n + p.ifaces.length, 0);
  const httpCount = base.http.length + plugins.reduce((n, p) => n + p.http.length, 0);
  const cliCount = base.cli.length + plugins.reduce((n, p) => n + p.cli.length, 0);
  return [
    "# PenguinHarness API Reference",
    "",
    `Generated from commit \`${base.git.sha}\` (${base.git.shortDate}) · Active plugins: **${plugins.length}**`,
    "",
    "- [Kernel (`@prismshadow/penguin-core/kernel`)](./kernel/index.md) — " +
      `${base.kernelCount} exported symbols`,
    `- [Modules](./modules/index.md) — ${modCount} active modules`,
    `- [Interfaces](./interfaces/index.md) — ${ifaceCount} active interfaces`,
    `- [External APIs (HTTP & CLI)](./apis/index.md) — ${httpCount} HTTP route groups, ${cliCount} CLI commands`,
    `- [Contribution Slots](./contributions.md) — ${base.slots.length} slots`,
    `- [Active Plugins](./plugins/index.md) — ${plugins.length} active plugins`,
    "",
  ].join("\n");
}

function renderRootIndex(
  nav: MdGuidesNav,
  base: MdBaseIndex,
  plugins: readonly MdPluginIndex[],
  meta: { gitSha: string; shortDate: string },
): string {
  const guideCount = nav.sections.reduce(
    (sum, s) => sum + s.pages.reduce((ps, p) => ps + 1 + (p.children?.length ?? 0), 0),
    0,
  );
  return [
    "# PenguinHarness Local Documentation (`$PENGUIN_HOME/docs`)",
    "",
    `Build: \`${meta.gitSha}\` (${meta.shortDate}) · Active plugins: **${plugins.length}**`,
    "",
    "## Sections",
    "",
    `- [Guides](./guides/index.md) — ${guideCount} bilingual guides (user, design, and configuration docs)`,
    `- [API Reference](./reference/index.md) — AST-generated reference for Kernel (${base.kernelCount}), Modules, Interfaces, HTTP/CLI APIs, and Contribution Slots`,
    `- [Active Plugins](./reference/plugins/index.md) — ${plugins.length} active plugins synchronized with this server`,
    "",
  ].join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const argVal = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const bundleOut = argVal("--bundle-out") ?? DEFAULT_BUNDLE_OUT;
  const repo = argVal("--repo") ?? DEFAULT_REPO;
  const res = buildDocsBundle({ repo, bundleOut });
  console.log(
    `Built docs-bundle (${res.hash}): ${res.guideFileCount} guide files, ${res.baseFileCount} base reference files, ${res.pluginCount} plugin bundles -> ${res.bundleOut}`,
  );
  const directOut = argVal("--out");
  if (directOut) {
    const pluginsArg = argVal("--plugins");
    const activePluginSlugs =
      pluginsArg !== undefined
        ? pluginsArg
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : "all";
    const mat = materializeFromBundle({
      bundleDir: res.bundleOut,
      outDir: path.resolve(directOut),
      activePluginSlugs,
    });
    console.log(
      `Materialized ${mat.fileCount} files (${mat.pluginCount} plugins) -> ${path.resolve(directOut)}`,
    );
  }
}
