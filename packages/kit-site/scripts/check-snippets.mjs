/**
 * Typechecks every ```tsx block in the docs MDX against the kit, so docs can't show API that
 * doesn't compile (docs/ui-rewrite/review-loop.md, deterministic gates).
 *
 *   node packages/kit-site/scripts/check-snippets.mjs
 *
 * Each block is tried as a module, as JSX, as statements followed by JSX, and as statements, and
 * the first form that parses is kept. Imports from the kit, react and lucide-react are replaced by
 * one shared import; other imports are kept. A block fenced ```tsx fragment is a deliberate excerpt
 * (a tutorial step building on an earlier block, or code needing a package the kit doesn't ship)
 * and is skipped. Exits 1 when any block fails to typecheck, printing `page.mdx block N: error`.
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
const lineMap = new Map(); // generated file → [{ start, page, block }]
const unparsed = [];
for (const dir of dirs) {
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".mdx"))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const blocks = [...src.matchAll(/```tsx([^\n]*)\n([\s\S]*?)```/g)]
      .filter((m) => !/\bfragment\b/.test(m[1]))
      .map((m) => m[2]);
    const page = `${path.basename(dir)}/${f}`;
    const lucide = new Set();
    const other = [];
    const parts = [];
    blocks.forEach((raw, idx) => {
      let b = raw
        .replace(/^import[\s\S]*?from\s+["']([^"']+)["'];?\s*$/gm, (m, from) => {
          if (from === "lucide-react") {
            for (const x of m.match(/\b\w+Icon\b/g) ?? []) lucide.add(x);
            return "";
          }
          if (from === "@prismshadow/penguin-kit" || from === "react") return "";
          other.push(m);
          return "";
        })
        .replace(/^"use client"\s*$/m, "");
      for (const x of b.match(/<(\w+Icon)\b/g) ?? []) if (!kitNames.has(x.slice(1))) lucide.add(x.slice(1));
      const t = b.trim();
      if (!t) return;
      const n = idx + 1;
      const k = t.search(/^</m);
      const forms = [
        `namespace B${n} {\n${t.replace(/^export default /gm, "export ")}\n}`,
        `export function Block${n}() { return (<>\n${t}\n</>) }`,
        ...(k > 0 ? [`export function Block${n}() {\n${t.slice(0, k)}\nreturn (<>\n${t.slice(k)}\n</>) }`] : []),
        `export function Block${n}() {\n${t}\nreturn null }`,
      ];
      const form = forms.find(parses);
      if (!form) unparsed.push(`${page} block ${n}`);
      else parts.push({ block: n, code: form });
    });
    if (!parts.length) continue;
    const name = `${path.basename(dir)}_${f.replace(".mdx", "").replace(/-/g, "_")}.tsx`;
    let body =
      `import * as React from "react"\n` +
      `import { ${values.join(", ")} } from "@prismshadow/penguin-kit"\n` +
      `import type { ${types.join(", ")} } from "@prismshadow/penguin-kit"\n` +
      (lucide.size ? `import { ${[...lucide].join(", ")} } from "lucide-react"\n` : "") +
      `${[...new Set(other)].join("\n")}\nvoid React\n`;
    const map = [];
    for (const p of parts) {
      map.push({ start: body.split("\n").length, page, block: p.block });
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
const errors = ts
  .getPreEmitDiagnostics(program)
  .filter((d) => d.file && files.includes(d.file.fileName))
  .map((d) => {
    const line = d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1;
    const hit = [...lineMap.get(d.file.fileName)].reverse().find((m) => m.start <= line);
    return `${hit?.page ?? d.file.fileName} block ${hit?.block ?? "?"}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
  });
for (const u of unparsed) errors.push(`${u}: does not parse as a module, JSX or statements`);
for (const e of errors) console.error(e);
console.log(`${files.length} pages checked, ${errors.length} problems`);
process.exitCode = errors.length ? 1 : 0;
