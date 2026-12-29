/**
 * Fails when the docs or the site link to a page that doesn't exist (docs/ui-rewrite/review-loop.md,
 * deterministic gates).
 *
 *   node packages/kit-site/scripts/check-links.mjs
 *
 * Scans every MDX page under src/content and the site's own TS/TSX (src/main.tsx, src/site,
 * src/pages, src/cards, src/stress) for internal links: Markdown `](…)` links, reference definitions
 * (`[r]: /…`), `href` / `to` attributes in double or single quotes or `{"…"}` braces, and
 * `to:` / `href:` / `url:` / `path:` keys in objects. In TS/TSX every string literal that starts
 * with a route's first segment (/docs, /view, /stress, /tokens …) is a link wherever it appears (an
 * array, any object key, a constant), and so is a template literal: one without `${}` is checked
 * whole, one with `${}` must have some route that starts with its static head (`/docs/${x}` needs a
 * route under /docs/). In MDX a template literal in a JSX attribute (`href={`/docs/x`}`) is checked
 * the same way, before inline code is blanked. Code fences and inline code in MDX are skipped,
 * since they show code rather than link. Demos (src/examples) are skipped too: their hrefs are
 * sample data.
 *
 * A relative MDX link (`./x`, `x`, `../x`) is resolved against the page's own URL. The real routes
 * come from the `<Route path>` list in src/main.tsx. A route with a parameter is expanded from the
 * files that serve it (see `collections`), every file under public/ is a route of its own, and so is
 * every file scripts/lib/agent-docs.mjs generates (/llms.txt, /docs/**.md, /skills.md). A
 * `?query` is ignored. A `#hash` (same page or another page) must name a heading id of the target
 * MDX page, computed with the site's own slugger (src/site/slug.ts); a hash on a non-MDX page is
 * not checked. The generated Markdown itself (llms.txt, every .md page, /skills.md and the skill's
 * references) is checked as served: each link resolved against the file's own URL must be a route
 * or a generated file, and a #hash on a generated .md must name one of its headings. Exits 1 when
 * any link misses, printing `file:line: target`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { designPages } from "../src/site/design-pages.ts";
import { createSlugger } from "../src/site/slug.ts";
import { SURFACE_IDS } from "../../ui-gallery/src/app/surfaces.ts";
import { agentFiles } from "./lib/agent-docs.mjs";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(site, "src");

const names = (dir, ext) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length))
    : [];

// What each parameterised route in main.tsx serves. A new parameterised route must be added here,
// or the check fails rather than guessing.
const collections = {
  "/docs/components/:name": names(path.join(src, "content/components"), ".mdx").filter((n) => !n.endsWith(".zh")),
  "/docs/:slug": names(path.join(src, "content/docs"), ".mdx").filter((n) => n !== "index" && !n.endsWith(".zh")),
  // The Design pages (src/site/design-pages.ts): generated, hand-written MDX and React pages alike.
  "/design/:slug": designPages.map((p) => p.slug).filter((s) => s !== "index"),
  "/patterns/:slug": names(path.join(src, "content/patterns"), ".mdx").filter((n) => !n.endsWith(".zh")),
  "/stress/:name": names(path.join(src, "stress"), ".tsx"),
  "/blocks/:category": ["dashboard", "settings", "lists", "files", "chat", "auth", "landing"],
  "/view/blocks/:name": names(path.join(src, "blocks"), ".tsx"),
  "/view/apps/:name": fs.readdirSync(path.join(site, "../../plugins/agent-development/skills/penguin-plugin/examples"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name),
  "/charts/:type": [...new Set(names(path.join(src, "charts"), ".tsx").map((n) => n.split("-")[0]))],
  "/view/:name": names(path.join(src, "examples"), ".tsx"),
  // The Gallery's surfaces (packages/ui-gallery/src/app/surfaces.ts).
  "/gallery/:id": [...SURFACE_IDS],
};

const routes = new Set();
const main = fs.readFileSync(path.join(src, "main.tsx"), "utf8");
if (/<Route\s+index\b/.test(main)) routes.add("/");
let failed = false;
// Unknown URLs render the site's 404 inside its chrome (src/site/not-found.tsx): main.tsx must
// keep its catch-all route, which is not itself a link target.
if (!/<Route\s+path="\*"/.test(main)) {
  console.error("check-links: main.tsx has no catch-all <Route path=\"*\"> for the 404 page");
  failed = true;
}
for (const [, p] of main.matchAll(/<Route\s+path="([^"]+)"/g)) {
  if (p === "*") continue;
  if (!p.includes(":")) {
    routes.add(p);
  } else if (collections[p]) {
    for (const n of collections[p]) routes.add(p.replace(/:[^/]+/, n));
  } else {
    console.error(`check-links: main.tsx route ${p} has a parameter this script can't expand; add it to collections`);
    failed = true;
  }
}

const walk = (dir, out = []) => {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const pub = path.join(site, "public");
for (const f of walk(pub)) routes.add("/" + path.relative(pub, f).split(path.sep).join("/"));
// The machine-readable docs the build emits (llms.txt, the .md pages, skills.md) are routes too.
for (const f of (await agentFiles()).keys()) routes.add(`/${f}`);

const files = [
  ...walk(path.join(src, "content")).filter((f) => f.endsWith(".mdx")),
  path.join(src, "main.tsx"),
  ...["site", "pages", "cards", "stress"].flatMap((d) => walk(path.join(src, d))).filter((f) => /\.tsx?$/.test(f)),
];

// Blank out code (keeping newlines, so line numbers hold) before looking for links.
const blank = (s) => s.replace(/[^\n]/g, " ");
// A fence closes on a run at least as long as its opener (```` holds ``` inside), as CommonMark reads it.
const stripFences = (s) => s.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]*\1[`~]*[ \t]*$/gm, blank);
const stripCode = (s) => stripFences(s).replace(/`[^`\n]*`/g, blank);

// The URL an MDX page is served at, and the heading ids it renders.
const contentDir = path.join(src, "content");
function pageUrl(file) {
  const rel = path.relative(contentDir, file).split(path.sep).join("/").replace(/(\.zh)?\.mdx$/, "");
  if (rel.startsWith("components/")) return `/docs/components/${rel.slice("components/".length)}`;
  if (rel === "design/index") return "/design";
  if (rel.startsWith("patterns/")) return `/patterns/${rel.slice("patterns/".length)}`;
  return rel === "docs/index" ? "/docs" : `/${rel}`;
}
/** The heading text as the rendered page has it: inline code kept, link targets and emphasis dropped. */
const headingText = (s) =>
  s
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_)(\S[\s\S]*?)\1/g, "$2")
    .replace(/\\(.)/g, "$1")
    .trim();
// page URL → one Set of heading ids per language file (page.mdx, page.zh.mdx). A #hash must be on
// every one, since the reader may be in either language. `## 标题 \{#id\}` sets the id (vite.config.ts).
const anchors = new Map();
for (const file of files.filter((f) => f.endsWith(".mdx"))) {
  const url = pageUrl(file);
  const ids = new Set();
  const slug = createSlugger();
  for (const m of stripFences(fs.readFileSync(file, "utf8")).matchAll(/^(#{2,3})\s+(.+?)\s*#*\s*$/gm)) {
    const given = m[2].match(/\s*\\\{#([a-z0-9-]+)\\\}$/);
    ids.add(given ? given[1] : slug(headingText(m[2])));
  }
  anchors.set(url, [...(anchors.get(url) ?? []), { file, ids }]);
}

const q = `(?:"([^"]*)"|'([^']*)')`;
const linkRes = [
  /\]\(([^)\s]+)/g, // [text](target)
  /^\s{0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm, // [ref]: target
  new RegExp(`\\b(?:href|to)=\\{?${q}`, "g"), // href="…", href='…', href={"…"}
  new RegExp(`\\b(?:to|href|url|path):\\s*${q}`, "g"), // { to: "…" }, { url: '…' }
];
const external = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
// TS/TSX: string and template literals that start with a route's first segment.
const heads = [...new Set([...routes].map((r) => r.split("/")[1]).filter(Boolean))].map((h) => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const seg = `/(?:${heads.join("|")})(?=[/#?"'\`$]|$)`;
const tsStringRe = new RegExp(`(["'])(${seg}[^"'\\n]*)\\1`, "g");
const tsTemplateRe = new RegExp(`\`(${seg}[^\`$]*)(\\$\\{)?`, "g");
const tsTemplateWholeRe = new RegExp(`\`(${seg}[^\`$]*)\``, "g");
// Block and line comments are prose, not links (keeping newlines, so line numbers hold).
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:"'`])\/\/[^\n]*/g, (m, p) => p + blank(m.slice(p.length)));
const problems = [];
let count = 0;
for (const file of files) {
  const mdx = file.endsWith(".mdx");
  let text = fs.readFileSync(file, "utf8");
  const base = mdx ? pageUrl(file) : null;
  // MDX JSX attributes holding a template literal (`href={`/docs/x`}`): inline-code stripping would
  // blank them, so they are read first and checked as TS template literals are.
  const jsxTemplates = [];
  if (mdx) {
    const fenceless = stripFences(text);
    for (const m of fenceless.matchAll(/\b(?:href|to)=\{\s*`([^`]*)`\s*\}/g)) {
      const line = fenceless.slice(0, m.index).split("\n").length;
      const dollar = m[1].indexOf("${");
      if (dollar === -1) {
        jsxTemplates.push({ raw: m[1], line });
        continue;
      }
      count++;
      const head = m[1].slice(0, dollar).split(/[?#]/)[0];
      if (!external.test(head) && head.startsWith("/") && ![...routes].some((r) => r.startsWith(head)))
        problems.push(`${path.relative(site, file)}:${line}: \`${m[1]}\` (no route starts with ${head})`);
    }
    text = stripCode(text);
  }
  if (!mdx) {
    text = stripComments(text);
    for (const m of text.matchAll(tsTemplateRe)) {
      if (!m[2]) continue; // no ${}: checked whole below, with the string literals
      count++;
      const head = m[1].split(/[?#]/)[0];
      if (![...routes].some((r) => r.startsWith(head)))
        problems.push(`${path.relative(site, file)}:${text.slice(0, m.index).split("\n").length}: \`${m[1]}\${…}\` (no route starts with ${head})`);
    }
  }
  const res = mdx
    ? linkRes
    : [tsStringRe, tsTemplateWholeRe];
  const found = [...jsxTemplates];
  for (const re of res)
    for (const m of text.matchAll(re))
      found.push({
        raw: mdx ? m.slice(1).find((x) => x !== undefined) : re === tsStringRe ? m[2] : m[1],
        line: text.slice(0, m.index).split("\n").length,
      });
  for (const { raw, line } of found) {
    if (!raw || external.test(raw)) continue;
    // A route pattern (main.tsx's <Route path="/docs/:slug">) is not a link.
    if (!mdx && raw.includes("/:")) continue;
    // Outside MDX only absolute and #hash links are links; other strings are data (route params, ids).
    if (!mdx && !raw.startsWith("/") && !raw.startsWith("#")) continue;
    if (!mdx && raw.startsWith("#")) continue;
    count++;
    const miss = (why) => problems.push(`${path.relative(site, file)}:${line}: ${raw}${why ? ` (${why})` : ""}`);
    const resolved = new URL(raw, `http://site${base ?? "/"}`);
    const target = decodeURI(resolved.pathname).replace(/(.)\/$/, "$1") || "/";
    if (!routes.has(target)) {
      miss(raw.startsWith("/") ? "" : `resolves to ${target}`);
      continue;
    }
    const hash = decodeURIComponent(resolved.hash.slice(1));
    for (const a of hash ? (anchors.get(target) ?? []) : [])
      if (!a.ids.has(hash)) miss(`no heading #${hash} in ${path.relative(site, a.file)}`);
  }
}

// A live example named on a page (<ComponentPreview name>, a pattern page's <Do example> and
// <Dont example>) must be a demo under src/examples, or the page shows "being rebuilt" in its place.
// A pattern page must name a group of src/site/pattern-groups.ts, or it is in no sidebar section.
const exampleNames = new Set(names(path.join(src, "examples"), ".tsx"));
const groupIds = [...fs.readFileSync(path.join(src, "site/pattern-groups.ts"), "utf8").matchAll(/\bid: "([\w-]+)"/g)].map((m) => m[1]);
for (const file of files.filter((f) => f.endsWith(".mdx"))) {
  const text = stripFences(fs.readFileSync(file, "utf8"));
  for (const m of text.matchAll(/<(?:ComponentPreview\b[^>]*?\bname|(?:Do|Dont)\b[^>]*?\bexample)="([^"]+)"/g)) {
    count++;
    if (!exampleNames.has(m[1]))
      problems.push(`${path.relative(site, file)}:${text.slice(0, m.index).split("\n").length}: example ${m[1]} (no src/examples/${m[1]}.tsx)`);
  }
  if (pageUrl(file).startsWith("/patterns/")) {
    const group = text.match(/^group:\s*"?([\w-]+)"?\s*$/m)?.[1];
    if (!group || !groupIds.includes(group))
      problems.push(`${path.relative(site, file)}: group ${group ?? "(none)"} is not one of src/site/pattern-groups.ts (${groupIds.join(", ")})`);
  }
}

// The served Markdown (llms.txt, llms-full.txt, every .md page, /skills.md and the skill's
// references) is what an agent follows, so its links are checked too: each one, resolved against
// the URL the file is served at, must be a route, and a `.md` / `.txt` link must be one of the
// generated files (anything else is a 404, or worse, the SPA's HTML). A #hash on a generated
// Markdown file must name one of its headings (GitHub-style ids, as an agent's renderer makes them).
const agent = await agentFiles();
const githubSlugger = () => {
  const seen = new Map();
  return (text) => {
    const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}
const mdAnchors = new Map();
const mdAnchorsOf = (file) => {
  if (!mdAnchors.has(file)) {
    const slug = githubSlugger();
    const ids = new Set();
    for (const m of stripFences(agent.get(file)).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) ids.add(slug(headingText(m[1])));
    mdAnchors.set(file, ids);
  }
  return mdAnchors.get(file);
};
let agentCount = 0;
for (const [file, body] of agent) {
  const text = stripCode(body);
  const pageAt = `http://site/${file}`;
  for (const m of text.matchAll(/\]\(<?([^)\s>]+)>?\)/g)) {
    const raw = m[1];
    if (external.test(raw)) continue;
    agentCount++;
    const line = text.slice(0, m.index).split("\n").length;
    const miss = (why) => problems.push(`(served) ${file}:${line}: ${raw} (${why})`);
    const resolved = new URL(raw, pageAt);
    const target = decodeURI(resolved.pathname).replace(/(.)\/$/, "$1") || "/";
    const hash = decodeURIComponent(resolved.hash.slice(1));
    if (/\.(md|txt)$/.test(target)) {
      if (!agent.has(target.slice(1)) && !routes.has(target)) {
        miss(`resolves to ${target}, which is not a generated file`);
        continue;
      }
      if (hash && agent.has(target.slice(1)) && target.endsWith(".md") && !mdAnchorsOf(target.slice(1)).has(hash))
        miss(`no heading #${hash} in ${target}`);
    } else if (!routes.has(target)) {
      miss(`resolves to ${target}, not a route`);
    } else if (hash) {
      for (const a of anchors.get(target) ?? []) if (!a.ids.has(hash)) miss(`no heading #${hash} in ${path.relative(site, a.file)}`);
    }
  }
}
count += agentCount;

for (const p of problems) console.error(p);
console.log(`check-links: ${count} internal links in ${files.length} files, ${routes.size} routes, ${problems.length} problems`);
if (failed || problems.length) process.exit(1);
