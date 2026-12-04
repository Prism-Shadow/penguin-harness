import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DOCS_NAV } from "../../src/lib/nav.js";
import { extractAll } from "./extract/index.js";
import { renderMarkdownBundle, type MdGuidePageEntry, type MdGuidesNav } from "./markdown.js";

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

function readGuideMeta(
  contentDir: string,
  slug: string,
): {
  titleEn: string;
  titleZh: string;
  descriptionEn: string;
} {
  const readOne = (lang: "en" | "zh") => {
    const file = path.join(contentDir, `${slug}.${lang}.md`);
    if (!fs.existsSync(file)) return { title: "", description: "" };
    const lines = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").split("\n");
    if (lines[0]?.trim() !== "---") return { title: "", description: "" };
    const meta: Record<string, string> = {};
    for (let i = 1; i < lines.length && lines[i]?.trim() !== "---"; i++) {
      const idx = lines[i]!.indexOf(":");
      if (idx === -1) continue;
      const k = lines[i]!.slice(0, idx).trim();
      const v = lines[i]!.slice(idx + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, "$2");
      if (k) meta[k] = v;
    }
    return { title: meta.title ?? "", description: meta.description ?? "" };
  };
  const en = readOne("en");
  const zh = readOne("zh");
  return {
    titleEn: en.title || zh.title || slug,
    titleZh: zh.title || en.title || slug,
    descriptionEn: en.description || zh.description,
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
      return { id: section.id, titleEn: label.en, titleZh: label.zh, pages };
    }),
  };
}

/** Build the portable `docs-bundle/` directory containing guides, base reference Markdown, and per-plugin reference bundles. */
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
    let guideFileCount = 0;
    emitFile("guides/nav.json", `${JSON.stringify(guidesNav)}\n`);
    if (fs.existsSync(contentDir)) {
      for (const file of fs
        .readdirSync(contentDir)
        .filter((f) => f.endsWith(".md"))
        .sort()) {
        emitFile(`guides/${file}`, fs.readFileSync(path.join(contentDir, file)));
        guideFileCount++;
      }
    }

    emitFile("reference/base-index.json", `${JSON.stringify(rendered.baseIndex)}\n`);
    for (const rel of [...rendered.baseFiles.keys()].sort()) {
      emitFile(`reference/base/${rel}`, rendered.baseFiles.get(rel)!);
    }

    for (const slug of [...rendered.plugins.keys()].sort()) {
      const entry = rendered.plugins.get(slug)!;
      emitFile(`reference/plugins/${slug}/plugin-index.json`, `${JSON.stringify(entry.index)}\n`);
      for (const rel of [...entry.files.keys()].sort()) {
        emitFile(`reference/plugins/${slug}/${rel}`, entry.files.get(rel)!);
      }
    }

    const hash = hasher.digest("hex").slice(0, 16);
    fs.writeFileSync(
      path.join(stageDir, "bundle-meta.json"),
      `${JSON.stringify({ version: 1, gitSha: data.git.sha, shortDate: data.git.shortDate, hash })}\n`,
    );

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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const argVal = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const res = buildDocsBundle({
    repo: argVal("--repo") ?? DEFAULT_REPO,
    bundleOut: argVal("--bundle-out") ?? DEFAULT_BUNDLE_OUT,
  });
  console.log(
    `Built docs-bundle (${res.hash}): ${res.guideFileCount} guides, ${res.baseFileCount} base refs, ${res.pluginCount} plugins -> ${res.bundleOut}`,
  );
}
