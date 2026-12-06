import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  MdGuidePageEntry,
  MdGuidesNav,
} from "@prismshadow/penguin-library-toolchain/docs-schema";
import { parseFrontmatter } from "@prismshadow/penguin-ui/site-text";
import { fromMarkdown } from "mdast-util-from-markdown";
import { visit } from "unist-util-visit";
import { DOC_SLUGS, DOCS_NAV } from "../../src/lib/nav.js";
import { extractAll } from "./extract/index.js";
import { renderMarkdownBundle } from "./markdown.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REFS_ROOT = path.resolve(HERE, "..");
const DOCS_PKG_ROOT = path.resolve(REFS_ROOT, "..");
const DEFAULT_REPO = process.env.PENGUIN_REFS_REPO || path.resolve(REFS_ROOT, "../../..");
const DEFAULT_BUNDLE_OUT =
  process.env.PENGUIN_DOCS_BUNDLE_OUT || path.join(REFS_ROOT, "dist", "docs-bundle");

const SECTION_LABELS: Record<string, string> = {
  start: "Getting Started",
  guides: "Guides",
  advanced: "Advanced",
  design: "Design",
  reference: "Reference",
};

function readGuideMeta(contentDir: string, slug: string): { title: string; description: string } {
  const file = path.join(contentDir, `${slug}.en.md`);
  if (!fs.existsSync(file)) return { title: slug, description: "" };
  const { meta } = parseFrontmatter(fs.readFileSync(file, "utf8"));
  return {
    title: meta.title?.trim() || slug,
    description: meta.description?.trim() ?? "",
  };
}

const KNOWN_GUIDE_SLUGS = new Set(DOC_SLUGS);

/** Rewrite website-root guide links (`](/slug)` / `](/slug#anchor)`) to local relative `.md` links using mdast (skips all code/blockquotes accurately). */
export function rewriteLocalGuideLinks(markdown: string): string {
  const edits: Array<{ start: number; end: number; replacement: string }> = [];
  visit(fromMarkdown(markdown), "link", (node) => {
    const m = /^\/([a-z0-9-]+)(#[^)\s]+)?$/.exec(node.url);
    if (!m || !KNOWN_GUIDE_SLUGS.has(m[1]!)) return;
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const slice = markdown.slice(start, end);
    const labelEnd = (node.children.at(-1)?.position?.end.offset ?? start + 1) - start;
    const destStart = slice.indexOf("](", Math.max(1, labelEnd));
    if (destStart === -1) return;
    const afterOpen = destStart + 2;
    const destEnd = slice.slice(afterOpen).search(/[\s)]/);
    if (destEnd === -1) return;
    const rawDest = slice.slice(afterOpen, afterOpen + destEnd);
    const rawPath = rawDest.split("#", 1)[0] ?? "";
    if (rawPath !== `/${m[1]}`) return;
    const rawFrag = rawDest.slice(rawPath.length);
    edits.push({
      start: start + afterOpen,
      end: start + afterOpen + destEnd,
      replacement: `./${m[1]}.md${rawFrag}`,
    });
  });
  let out = markdown;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
  }
  return out;
}

function buildGuidesNav(contentDir: string): MdGuidesNav {
  return {
    version: 1,
    sections: DOCS_NAV.map((section) => {
      const title = SECTION_LABELS[section.id] ?? section.id;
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
      return { id: section.id, title, pages };
    }),
  };
}

/** Build the portable `docs-bundle/` directory containing English guides and base platform reference Markdown. */
export function buildDocsBundle(options: { repo?: string; bundleOut?: string } = {}): {
  bundleOut: string;
  hash: string;
  baseFileCount: number;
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
        .filter((f) => f.endsWith(".en.md"))
        .sort()) {
        const outName = `${file.slice(0, -".en.md".length)}.md`;
        const raw = fs.readFileSync(path.join(contentDir, file), "utf8");
        emitFile(`guides/${outName}`, rewriteLocalGuideLinks(raw));
        guideFileCount++;
      }
    }

    emitFile("reference/base-index.json", `${JSON.stringify(rendered.baseIndex)}\n`);
    for (const rel of [...rendered.baseFiles.keys()].sort()) {
      emitFile(`reference/base/${rel}`, rendered.baseFiles.get(rel)!);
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
    `Built docs-bundle (${res.hash}): ${res.guideFileCount} guides, ${res.baseFileCount} base refs -> ${res.bundleOut}`,
  );
}
