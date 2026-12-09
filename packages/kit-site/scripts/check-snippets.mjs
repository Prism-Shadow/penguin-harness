/**
 * Typechecks every ```tsx, ```ts, ```jsx, ```js and ```diff block in the docs MDX against the kit,
 * so docs can't show API that doesn't compile (docs/ui-rewrite/review-loop.md, deterministic gates).
 *
 *   node packages/kit-site/scripts/check-snippets.mjs [--content <dir>]
 *
 * Each block is tried as a module, as JSX, as statements followed by JSX, and as statements, and
 * the first form that parses is kept. A diff is checked as its post-image (context and + lines).
 * Every name a block imports from the kit must be a kit export, and a page's blocks see only the kit
 * names some block on the page imports (fragments included), so a part used without an import fails. Imports from
 * react and lucide-react are merged per page; other imports are kept. A block fenced ```tsx fragment
 * (or ```diff fragment) is a deliberate excerpt (a tutorial step building on an earlier block, or
 * code needing a package the kit doesn't ship) and is not typechecked, though its kit imports are. Exits 1 on any problem, printing
 * `page.mdx block N (line L): error`, where N is the Nth fence on the page and L the MDX line.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, "..");
const kitIndex = path.resolve(site, "../kit/src/index.ts");
const ts = createRequire(import.meta.url)("typescript");
const out = path.join(site, "node_modules/.cache/check-snippets");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// The kit's public names, split into values and type-only exports.
const kitProgram = ts.createProgram([kitIndex], { jsx: ts.JsxEmit.ReactJSX, skipLibCheck: true, noEmit: true });
const checker = kitProgram.getTypeChecker();
const kitExports = checker.getExportsOfModule(checker.getSymbolAtLocation(kitProgram.getSourceFile(kitIndex)));
const isValue = (s) => {
  const t = s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
  return (t.flags & ts.SymbolFlags.Value) !== 0;
};
const values = kitExports.filter(isValue).map((s) => s.name);
const types = kitExports.filter((s) => !isValue(s)).map((s) => s.name);
const kitNames = new Set([...values, ...types]);

const parses = (code) =>
  ts.createSourceFile("x.tsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).parseDiagnostics.length === 0;

// --content <dir> checks another content root (with components/ and docs/ inside), e.g. in tests.
const at = process.argv.indexOf("--content");
const content = at > 0 ? path.resolve(process.argv[at + 1]) : path.join(site, "src/content");
const dirs = ["components", "docs"].map((d) => path.join(content, d)).filter((d) => fs.existsSync(d));
const files = [];
const lineMap = new Map(); // generated file → [{ start, page, block, line }]
const errors = [];
const CHECKED = new Set(["tsx", "ts", "jsx", "js", "diff"]);
const importRe = /^import\s+([\s\S]*?)\s+from\s+["']([^"']+)["'];?\s*$/gm;

/** The names an import clause binds: `{ A, type B, C as D }`, `* as R`, `Def`. */
function importedNames(clause) {
  const names = [];
  const braces = clause.match(/\{([\s\S]*)\}/);
  if (braces)
    for (const part of braces[1].split(",")) {
      const m = part.trim().replace(/^type\s+/, "").match(/^(\w+)(?:\s+as\s+(\w+))?$/);
      if (m) names.push({ name: m[1], local: m[2] ?? m[1] });
    }
  const rest = clause.replace(/\{[\s\S]*\}/, "").replace(/^type\s+/, "");
  const ns = rest.match(/\*\s+as\s+(\w+)/);
  if (ns) names.push({ name: "*", local: ns[1] });
  const def = rest.replace(/\*\s+as\s+\w+/, "").replace(/,/g, " ").trim();
  if (def) names.push({ name: "default", local: def });
  return names;
}

for (const dir of dirs) {
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".mdx"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const page = `${path.basename(dir)}/${f}`;
    // Every fence counts toward the block number, so "block N" is the Nth fence on the page.
    const fences = [...src.matchAll(/^```(\w*)([^\n]*)\n([\s\S]*?)^```/gm)].map((m, i) => ({
      n: i + 1,
      lang: m[1],
      meta: m[2],
      body: m[3],
      line: src.slice(0, m.index).split("\n").length,
    }));
    const kitImported = new Set();
    const reactImported = new Set();
    const lucide = new Set();
    const other = [];
    const parts = [];
    for (const fence of fences) {
      if (!CHECKED.has(fence.lang)) continue;
      const fragment = /\bfragment\b/.test(fence.meta);
      const where = `${page} block ${fence.n} (line ${fence.line})`;
      // A diff is checked as its post-image: context and added lines.
      const raw =
        fence.lang === "diff"
          ? fence.body
              .split("\n")
              .filter((l) => !l.startsWith("-"))
              .map((l) => (l.startsWith("+") || l.startsWith(" ") ? l.slice(1) : l))
              .join("\n")
          : fence.body;
      let b = raw
        .replace(importRe, (m, clause, from) => {
          const names = importedNames(clause);
          if (from === "lucide-react") {
            for (const x of names) lucide.add(x.local);
            return "";
          }
          if (from === "@prismshadow/penguin-kit") {
            for (const x of names) {
              if (!kitNames.has(x.name)) errors.push(`${where}: imports ${x.name}, which @prismshadow/penguin-kit does not export`);
              else kitImported.add(x.name);
            }
            return "";
          }
          if (from === "react") {
            for (const x of names) if (x.name !== "*" && x.name !== "default") reactImported.add(x.name);
            return "";
          }
          if (!fragment) other.push(m);
          return "";
        })
        .replace(/^"use client"\s*$/m, "");
      // A fragment is not typechecked, but its kit imports are still checked and still count.
      if (fragment) continue;
      for (const x of b.match(/<(\w+Icon)\b/g) ?? []) if (!kitNames.has(x.slice(1))) lucide.add(x.slice(1));
      const t = b.trim();
      if (!t) continue;
      const n = fence.n;
      const k = t.search(/^</m);
      const forms = [
        `namespace B${n} {\n${t.replace(/^export default /gm, "export ")}\n}`,
        `export function Block${n}() { return (<>\n${t}\n</>) }`,
        ...(k > 0 ? [`export function Block${n}() {\n${t.slice(0, k)}\nreturn (<>\n${t.slice(k)}\n</>) }`] : []),
        `export function Block${n}() {\n${t}\nreturn null }`,
      ];
      const form = forms.find(parses);
      if (!form) errors.push(`${where}: does not parse as a module, JSX or statements`);
      else parts.push({ block: n, line: fence.line, code: form });
    }
    if (!parts.length) continue;
    // Only the kit names the page imports are in scope, so a block that uses a part no block on
    // the page imports fails with "Cannot find name".
    const kv = values.filter((v) => kitImported.has(v));
    const kt = types.filter((v) => kitImported.has(v));
    const name = `${path.basename(dir)}_${f.replace(".mdx", "").replace(/-/g, "_")}.tsx`;
    let body =
      `import * as React from "react"\n` +
      (reactImported.size ? `import { ${[...reactImported].join(", ")} } from "react"\n` : "") +
      (kv.length ? `import { ${kv.join(", ")} } from "@prismshadow/penguin-kit"\n` : "") +
      (kt.length ? `import type { ${kt.join(", ")} } from "@prismshadow/penguin-kit"\n` : "") +
      (lucide.size ? `import { ${[...lucide].join(", ")} } from "lucide-react"\n` : "") +
      `${[...new Set(other)].join("\n")}\nvoid React\n`;
    const map = [];
    for (const p of parts) {
      map.push({ start: body.split("\n").length, page, block: p.block, line: p.line });
      body += `\n${p.code}\n`;
    }
    fs.writeFileSync(path.join(out, name), body);
    files.push(path.join(out, name));
    lineMap.set(path.join(out, name), map);
  }
}

const nm = path.join(site, "node_modules");
const program = ts.createProgram(files, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  isolatedModules: true,
  types: ["react", "react-dom", "node"],
  typeRoots: [path.join(nm, "@types")],
  baseUrl: nm,
  // The generated files live under node_modules/.cache, which module lookup doesn't climb out of.
  paths: {
    "@prismshadow/penguin-kit": [kitIndex],
    react: [path.join(nm, "@types/react")],
    "react/*": [path.join(nm, "@types/react/*")],
    "react-dom": [path.join(nm, "@types/react-dom")],
    "react-dom/*": [path.join(nm, "@types/react-dom/*")],
    "*": [path.join(nm, "*"), path.join(nm, "@types/*")],
  },
});
for (const d of ts.getPreEmitDiagnostics(program).filter((d) => d.file && files.includes(d.file.fileName))) {
  const line = d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1;
  const hit = [...lineMap.get(d.file.fileName)].reverse().find((m) => m.start <= line);
  const at = hit ? `${hit.page} block ${hit.block} (line ${hit.line})` : d.file.fileName;
  errors.push(`${at}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
}
for (const e of errors) console.error(e);
console.log(`${files.length} pages checked, ${errors.length} problems`);
process.exitCode = errors.length ? 1 : 0;
