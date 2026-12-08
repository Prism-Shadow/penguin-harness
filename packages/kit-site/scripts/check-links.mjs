/**
 * Fails when the docs or the site link to a page that doesn't exist (docs/ui-rewrite/review-loop.md,
 * deterministic gates).
 *
 *   node packages/kit-site/scripts/check-links.mjs
 *
 * Scans every MDX page under src/content and the site's own TSX (src/main.tsx, src/site, src/pages,
 * src/cards) for internal links: `](/…)`, `href="/…"`, `to="/…"` and `{ to: "/…" }` objects. Code fences and inline code in
 * MDX are skipped, since they show code rather than link. Demos (src/examples) are skipped too: their
 * hrefs are sample data.
 *
 * The real routes come from the `<Route path>` list in src/main.tsx. A route with a parameter is
 * expanded from the files that serve it (see `collections`), and every file under public/ is a route
 * of its own. A `#hash` or `?query` is ignored. Exits 1 when any link misses, printing
 * `file:line: /target`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(site, "src");

const names = (dir, ext) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length))
    : [];

// What each parameterised route in main.tsx serves. A new parameterised route must be added here,
// or the check fails rather than guessing.
const collections = {
  "/docs/components/:name": names(path.join(src, "content/components"), ".mdx"),
  "/docs/:slug": names(path.join(src, "content/docs"), ".mdx").filter((n) => n !== "index"),
  "/stress/:name": names(path.join(src, "stress"), ".tsx"),
  "/view/:name": names(path.join(src, "examples"), ".tsx"),
};

const routes = new Set();
const main = fs.readFileSync(path.join(src, "main.tsx"), "utf8");
if (/<Route\s+index\b/.test(main)) routes.add("/");
let failed = false;
for (const [, p] of main.matchAll(/<Route\s+path="([^"]+)"/g)) {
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

const files = [
  ...walk(path.join(src, "content")).filter((f) => f.endsWith(".mdx")),
  path.join(src, "main.tsx"),
  ...["site", "pages", "cards"].flatMap((d) => walk(path.join(src, d))).filter((f) => f.endsWith(".tsx")),
];

// Blank out code (keeping newlines, so line numbers hold) before looking for links.
const blank = (s) => s.replace(/[^\n]/g, " ");
const stripCode = (s) =>
  s.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, blank).replace(/`[^`\n]*`/g, blank);

const linkRes = [/\]\((\/[^)\s]*)/g, /\bhref="(\/[^"]*)"/g, /\bto="(\/[^"]*)"/g, /\b(?:to|href):\s*"(\/[^"]*)"/g];
const problems = [];
let count = 0;
for (const file of files) {
  let text = fs.readFileSync(file, "utf8");
  if (file.endsWith(".mdx")) text = stripCode(text);
  for (const re of linkRes) {
    for (const m of text.matchAll(re)) {
      count++;
      const target = m[1].replace(/[?#].*$/, "").replace(/(.)\/$/, "$1") || "/";
      if (routes.has(target)) continue;
      const line = text.slice(0, m.index).split("\n").length;
      problems.push(`${path.relative(site, file)}:${line}: ${m[1]}`);
    }
  }
}

for (const p of problems) console.error(p);
console.log(`check-links: ${count} internal links in ${files.length} files, ${routes.size} routes, ${problems.length} problems`);
if (failed || problems.length) process.exit(1);
