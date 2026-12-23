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
 * code needing a package the kit doesn't ship). It is typechecked in a lenient harness: every kit
 * export, React's hooks and lucide icons are in scope, and every other name it leaves undeclared
 * becomes `any`, so what is checked is the kit's API (part names, props, prop types). An opening
 * tag alone gets its closing tag; an excerpt that parses in no form is counted, not failed. Exits 1 on any problem, printing
 * `page.mdx block N (line L): error`, where N is the Nth fence on the page and L the MDX line.
 *
 * Fences are found as CommonMark does: three or more backticks or tildes, indented or not (a fence
 * inside a JSX block such as <Steps> is dedented by its opening indent), closed by a run of the same
 * character at least as long. The language is lower-cased and `typescript` / `javascript` map to
 * ts / js; a fence with no language or one outside LANGS fails, so code can't slip past unchecked.
 * `import * as Kit from "@prismshadow/penguin-kit"` brings the whole kit into scope as Kit.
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
// The kit's agent skill (packages/kit/skills, plain .md) is checked with the docs it is built from.
const skills = path.resolve(site, "../kit/skills");
const skillDirs =
  at > 0 || !fs.existsSync(skills)
    ? []
    : fs.readdirSync(skills).flatMap((s) => ["", "references", "references/patterns"].map((d) => path.join(skills, s, d)));
const dirs = [...["components", "docs", "patterns"].map((d) => path.join(content, d)), ...skillDirs].filter((d) => fs.existsSync(d));
const files = [];
const lineMap = new Map(); // generated file → [{ start, page, block, line }]
const errors = [];
const fragmentPages = []; // pages with ```tsx fragment blocks, checked in the lenient harness
const fragSkipped = []; // fragments too partial to parse in any form
const CHECKED = new Set(["tsx", "ts", "jsx", "js", "diff"]);
// Languages a fence may name; the ones not in CHECKED are shown as-is.
// No mdx: an MDX fence holds JSX this script cannot typecheck, so show it as tsx instead.
const LANGS = new Set([...CHECKED, "bash", "sh", "shell", "css", "text", "txt", "json", "jsonc", "html", "md", "yaml", "yml"]);
const LANG_ALIAS = { typescript: "ts", javascript: "js" };

/** Every fenced code block in an MDX source: { n, lang, meta, body, line } (line is 1-based). */
function findFences(src) {
  const lines = src.split("\n");
  const fences = [];
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^(\s*)(`{3,}|~{3,})\s*([^\s`]*)(.*)$/);
    if (!open) continue;
    const [, indent, run, lang, meta] = open;
    const close = new RegExp(`^\\s*${run[0] === "`" ? "`" : "~"}{${run.length},}\\s*$`);
    let j = i + 1;
    while (j < lines.length && !close.test(lines[j])) j++;
    const body = lines
      .slice(i + 1, j)
      .map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.trimStart()))
      .join("\n");
    const raw = lang.toLowerCase();
    fences.push({ n: fences.length + 1, lang: LANG_ALIAS[raw] ?? raw, rawLang: lang, meta, body: body ? `${body}\n` : "", line: i + 1 });
    i = j;
  }
  return fences;
}
/** React's hooks and helpers, in scope in a fragment that uses them bare (useState) without importing. */
const DOM_WORDS = ["open", "close", "name", "status", "event", "length", "parent", "top", "self", "origin", "closed", "print", "find", "stop", "focus", "blur"];
const REACT_HOOKS = ["useState", "useEffect", "useMemo", "useRef", "useCallback", "useId", "useContext", "useReducer", "useLayoutEffect", "useTransition", "useDeferredValue", "useOptimistic"];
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
  for (const f of fs.readdirSync(dir).filter((f) => /\.mdx?$/.test(f))) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const page = `${path.basename(dir)}/${f}`;
    // Every fence counts toward the block number, so "block N" is the Nth fence on the page.
    const fences = findFences(src);
    const kitImported = new Set();
    const reactImported = new Set();
    const lucide = new Set();
    const other = [];
    const parts = [];
    const fragParts = [];
    for (const fence of fences) {
      const where = `${page} block ${fence.n} (line ${fence.line})`;
      if (!fence.lang) {
        errors.push(`${where}: a code fence needs a language (${[...LANGS].join(", ")})`);
        continue;
      }
      if (!LANGS.has(fence.lang)) {
        errors.push(`${where}: unknown fence language "${fence.rawLang}" (use one of ${[...LANGS].join(", ")})`);
        continue;
      }
      if (!CHECKED.has(fence.lang)) continue;
      // `fragment` counts only as a bare meta word: title="my-fragment-demo.tsx" is not one.
      const fragment = /(^|\s)fragment(\s|$)/.test(fence.meta.replace(/"[^"]*"|'[^']*'/g, " "));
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
            // A namespace import resolves to the kit itself, so Kit.Button is checked like Button.
            const ns = names.find((x) => x.name === "*");
            if (ns) {
              other.push(`import * as ${ns.local} from "@prismshadow/penguin-kit"`);
              return "";
            }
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
      if (!fragment) for (const x of b.match(/<(\w+Icon)\b/g) ?? []) if (!kitNames.has(x.slice(1))) lucide.add(x.slice(1));
      // A fragment's side-effect imports (`import "./app.css"`) are the app's, not the kit's.
      if (fragment) b = b.replace(/^import\s+["'][^"']+["'];?\s*$/gm, "");
      let t = b.trim();
      // An excerpt that is only an opening tag (`<Drawer disablePointerDismissal>`) gets its close.
      const open = fragment && t.match(/^<([A-Z][\w.]*)(?:\s[^]*?)?(?<!\/)>$/);
      if (open && !t.includes(`</${open[1]}>`)) t = `${t}\n</${open[1]}>`;
      if (!t) continue;
      const n = fence.n;
      const k = t.search(/^</m);
      const jsxFirst = fragment && t.startsWith("<");
      const forms = [
        ...(jsxFirst ? [`export function Block${n}() { return (<>\n${t}\n</>) }`] : []),
        `namespace B${n} {\n${t.replace(/^export default /gm, "export ")}\n}`,
        `export function Block${n}() { return (<>\n${t}\n</>) }`,
        ...(k > 0 ? [`export function Block${n}() {\n${t.slice(0, k)}\nreturn (<>\n${t.slice(k)}\n</>) }`] : []),
        `export function Block${n}() {\n${t}\nreturn null }`,
        // An excerpt may be a run of object members or JSX attributes; try it inside a literal.
        ...(fragment ? [`export const Block${n} = {\n${t}\n}`, `export const Block${n} = (<div\n${t}\n/>)`] : []),
      ];
      const form = forms.find(parses);
      // A fragment is checked in a lenient harness (below): names it uses but never declares (the
      // earlier tutorial step, a package the kit doesn't ship) are declared as any, so what is left
      // is the kit's own API: part names, props and their types. One that does not parse in any
      // form is an excerpt too partial to check and is counted, not failed.
      if (fragment) {
        if (form) fragParts.push({ page, block: n, line: fence.line, code: form });
        else fragSkipped.push(where);
        continue;
      }
      if (!form) errors.push(`${where}: does not parse as a module, JSX or statements`);
      else parts.push({ block: n, line: fence.line, code: form });
    }
    if (fragParts.length) fragmentPages.push({ page, dir, f, kitImported: new Set(kitImported), reactImported: new Set(reactImported), lucide: new Set(lucide), parts: fragParts });
    if (!parts.length) continue;
    // Only the kit names the page imports are in scope, so a block that uses a part no block on
    // the page imports fails with "Cannot find name".
    const kv = values.filter((v) => kitImported.has(v));
    const kt = types.filter((v) => kitImported.has(v));
    const name = `${path.basename(dir)}_${f.replace(/\.mdx?$/, "").replace(/-/g, "_")}.tsx`;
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
// Fragments: one file per page with every kit export in scope (an excerpt often uses a part the
// earlier step imported), React, lucide icons, and `declare` stubs for every other name the
// excerpt leaves undeclared, found by compiling and reading "Cannot find name" until none is left.
const fragOptions = { ...program.getCompilerOptions(), noImplicitAny: false, noUnusedLocals: false };
const fragFiles = new Map(); // file → { page, header, parts, declared:Set }
for (const fp of fragmentPages) {
  const name = path.join(out, `fragment_${path.basename(fp.dir)}_${fp.f.replace(/\.mdx?$/, "").replace(/-/g, "_")}.tsx`);
  const icons = new Set(fp.lucide);
  for (const p of fp.parts) for (const x of p.code.match(/<(\w+Icon)\b/g) ?? []) if (!kitNames.has(x.slice(1))) icons.add(x.slice(1));
  const header =
    `import * as React from "react"\n` +
    `import { ${values.join(", ")} } from "@prismshadow/penguin-kit"\n` +
    `import type { ${types.join(", ")} } from "@prismshadow/penguin-kit"\n` +
    (icons.size ? `import { ${[...icons].join(", ")} } from "lucide-react"\n` : "") +
    `const { ${[...REACT_HOOKS].join(", ")} } = React\nvoid React\n` +
    // An excerpt's own variables can share a name with a DOM global (`{ open }` is window.open):
    // shadow the ones that read as ordinary words, so they count as the excerpt's undeclared names.
    DOM_WORDS.map((w) => `declare const ${w}: any\n`).join("");
  fragFiles.set(name, { page: fp.page, header, parts: fp.parts, declared: new Set() });
}
const NOT_FOUND = new Set([2304, 2552, 2582, 2583, 2503, 2686, 2749, 18004]);
const fragErrors = [];
let fragRounds = 0;
for (; fragRounds < 6 && fragFiles.size; fragRounds++) {
  const maps = new Map();
  for (const [file, ff] of fragFiles) {
    // A stand-in: any as a value, and a generic type that is any.
    let body =
      ff.header + [...ff.declared].map((d) => `declare const ${d}: any\ntype ${d}<A = any, B = any, C = any, D = any> = any\n`).join("");
    const map = [];
    for (const p of ff.parts) {
      map.push({ start: body.split("\n").length, page: ff.page, block: p.block, line: p.line });
      body += `\n${p.code}\n`;
    }
    fs.writeFileSync(file, body);
    maps.set(file, map);
  }
  const fp = ts.createProgram([...fragFiles.keys()], fragOptions);
  let added = false;
  fragErrors.length = 0;
  for (const d of ts.getPreEmitDiagnostics(fp).filter((d) => d.file && fragFiles.has(d.file.fileName))) {
    const ff = fragFiles.get(d.file.fileName);
    const missing = NOT_FOUND.has(d.code) && String(ts.flattenDiagnosticMessageText(d.messageText, " ")).match(/(?:name|property) '([\w$]+)'/)?.[1];
    if (missing && !ff.declared.has(missing)) {
      ff.declared.add(missing);
      added = true;
      continue;
    }
    // A name declared as any already: its use is unchecked, not an error; nor is calling such a
    // stand-in with type arguments (2347, `useReactTable<Payment>()`).
    if (missing || d.code === 2347) continue;
    const line = d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1;
    const hit = [...maps.get(d.file.fileName)].reverse().find((m) => m.start <= line);
    fragErrors.push(`${hit ? `${hit.page} block ${hit.block} (line ${hit.line}, fragment)` : d.file.fileName}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
  }
  if (!added) break;
}
errors.push(...fragErrors);
const fragCount = [...fragFiles.values()].reduce((n, f) => n + f.parts.length, 0);

for (const e of errors) console.error(e);
console.log(
  `${files.length} pages checked, ${fragCount} fragments typechecked in the lenient harness (${fragSkipped.length} too partial to parse), ${errors.length} problems`
);
process.exitCode = errors.length ? 1 : 0;
