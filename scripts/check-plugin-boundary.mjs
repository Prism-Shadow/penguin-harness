#!/usr/bin/env node
/**
 * Blacklist-based Pure-DI Plugin & Library Boundary Checker (TS AST).
 *
 * Design principles:
 *  - Blacklist + owner exemptions (never false-positives on normal third-party bundled deps,
 *    or on a module that OWNS the capability such as HttpModule importing `hono`).
 *  - Always allows `import type` / `export type` (zero runtime coupling).
 *  - Enforces:
 *      1. `no-direct-hono`: plugins must obtain routers/HTTP helpers from injected HttpModule.
 *      2. `no-direct-library-import`: plugins must not value-import private `@prismshadow/penguin-library-*`
 *         packages (CLI halves temporarily exempt `@prismshadow/penguin-library-cli`).
 *      3. `no-cross-plugin-import`: plugins must not value-import another `@penguinharness/*` plugin.
 *      4. `no-direct-server-import`: plugins must not value-import `@prismshadow/penguin-server` internals
 *         (official public surfaces `@prismshadow/penguin-server/api` and `/plugin` are exempted).
 *      5. `no-direct-resources-claim`: plugins must not call `*.resources.claim(...)` directly.
 *  - Optional `--check-libraries`: also audits cross-package value imports across `library/*`
 *    (supporting `--baseline <file>` / `--update-baseline` ratchet mode: only decrease, never grow).
 *
 * Usage:
 *   node scripts/check-plugin-boundary.mjs [--strict] [--check-libraries] [--baseline <json>] [--update-baseline] [targets...]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const require = createRequire(path.join(REPO_ROOT, "package.json"));
const ts = require("typescript");

function pluginNameOf(relPosix) {
  const m = relPosix.match(/^plugins\/([^/]+)\//);
  return m ? m[1] : null;
}

function libraryNameOf(relPosix) {
  const m = relPosix.match(/^library\/([^/]+)\//);
  return m ? m[1] : null;
}

const BLACKLIST = [
  {
    id: "no-direct-hono",
    match: (spec) => spec === "hono" || spec.startsWith("hono/") || spec.startsWith("@hono/"),
    isExempt: (rel) =>
      rel.startsWith("packages/server/src/http/") || rel.startsWith("library/http/"),
    hint: "Bind a route mount (RouteMount from @prismshadow/penguin-server/plugin): the host builds the group with its own Hono and hands it to the mount; the HTTP helpers (HttpError, badRequest, requireHuman, ...) come from the same face.",
  },
  {
    id: "no-direct-library-import",
    match: (spec) => spec.startsWith("@prismshadow/penguin-library-"),
    isExempt: (rel, spec) => {
      // Allow a library package to import itself, and allow packages/server/src/auth/plugin.ts (L0 auth adapter) its own auth library.
      const m = spec.match(/^@prismshadow\/penguin-library-([^/]+)/);
      const targetLib = m ? m[1] : "";
      if (libraryNameOf(rel) === targetLib) return true;
      if (rel.startsWith("packages/server/src/auth/") && targetLib === "auth") return true;
      // Allow CLI halves to use shared CLI formatting helpers until folded into a public CLI plugin surface.
      if (rel.includes("/src/cli/") && targetLib === "cli") return true;
      return false;
    },
    hint: "Plugins must not value-import private @prismshadow/penguin-library-* internals; use @prismshadow/penguin-server/plugin or DI.",
  },
  {
    id: "no-cross-plugin-import",
    match: (spec) => spec.startsWith("@penguinharness/"),
    isExempt: (rel, spec) => {
      const owner = pluginNameOf(rel);
      const target = spec.split("/")[1];
      return owner !== null && owner === target;
    },
    hint: "Plugins must not value-import another @penguinharness/* plugin directly; communicate via DI interfaces or slots.",
  },
  {
    id: "no-direct-server-import",
    match: (spec) =>
      spec === "@prismshadow/penguin-server" ||
      (spec.startsWith("@prismshadow/penguin-server/") &&
        spec !== "@prismshadow/penguin-server/api" &&
        spec !== "@prismshadow/penguin-server/plugin"),
    isExempt: (rel) => rel.startsWith("packages/server/"),
    hint: "Plugins must not value-import packages/server internals; use `import type` from @prismshadow/penguin-server/api or @prismshadow/penguin-server/plugin.",
  },
];

function collectTsFiles(targetPath, out) {
  const full = path.resolve(REPO_ROOT, targetPath);
  if (!fs.existsSync(full)) return;
  const st = fs.statSync(full);
  if (st.isFile()) {
    if (/\.(ts|tsx|mts)$/.test(full) && !full.endsWith(".d.ts")) out.push(full);
    return;
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "test") continue;
    collectTsFiles(path.join(full, entry.name), out);
  }
}

function scanPluginFile(absPath) {
  const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
  const code = fs.readFileSync(absPath, "utf8");
  const kind = absPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(absPath, code, ts.ScriptTarget.Latest, true, kind);
  const violations = [];

  const posOf = (node) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return { line: line + 1, col: character + 1 };
  };

  const checkSpecifier = (spec, node) => {
    for (const rule of BLACKLIST) {
      if (!rule.match(spec)) continue;
      if (rule.isExempt(rel, spec)) continue;
      const { line, col } = posOf(node);
      violations.push({
        key: `${rule.id}|${rel}|${spec}`,
        file: rel,
        line,
        col,
        rule: rule.id,
        specifier: spec,
        hint: rule.hint,
      });
    }
  };

  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const isTypeOnly =
        Boolean(clause?.isTypeOnly) ||
        (clause?.name === undefined &&
          clause?.namedBindings !== undefined &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.length > 0 &&
          clause.namedBindings.elements.every((el) => el.isTypeOnly));
      if (!isTypeOnly) checkSpecifier(node.moduleSpecifier.text, node);
    }

    if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const allTypeExports =
        node.exportClause &&
        ts.isNamedExports(node.exportClause) &&
        node.exportClause.elements.length > 0 &&
        node.exportClause.elements.every((el) => el.isTypeOnly);
      if (!allTypeExports) checkSpecifier(node.moduleSpecifier.text, node);
    }

    if (ts.isCallExpression(node)) {
      const arg0 = node.arguments[0];
      if (
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
        arg0 &&
        ts.isStringLiteral(arg0)
      ) {
        checkSpecifier(arg0.text, node);
      }
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "claim" &&
        ts.isPropertyAccessExpression(node.expression.expression) &&
        node.expression.expression.name.text === "resources"
      ) {
        const { line, col } = posOf(node);
        violations.push({
          key: `no-direct-resources-claim|${rel}|${node.expression.getText(sf)}`,
          file: rel,
          line,
          col,
          rule: "no-direct-resources-claim",
          specifier: node.expression.getText(sf),
          hint: "Do not reach into hmr.resources.claim() directly from a plugin; declare a DI @Use() dependency or slot.",
        });
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

function scanLibraryCrossImports() {
  const files = [];
  collectTsFiles("library", files);
  const counts = {};
  for (const absPath of files) {
    const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
    const fromLib = libraryNameOf(rel);
    if (!fromLib) continue;
    const code = fs.readFileSync(absPath, "utf8");
    const kind = absPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(absPath, code, ts.ScriptTarget.Latest, true, kind);
    const visit = (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const isTypeOnly =
          Boolean(clause?.isTypeOnly) ||
          (clause?.name === undefined &&
            clause?.namedBindings !== undefined &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length > 0 &&
            clause.namedBindings.elements.every((el) => el.isTypeOnly));
        if (!isTypeOnly) {
          const m = node.moduleSpecifier.text.match(/^@prismshadow\/penguin-library-([^/]+)/);
          if (m && m[1] !== fromLib) {
            const edge = `${fromLib}->${m[1]}`;
            counts[edge] = (counts[edge] ?? 0) + 1;
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return counts;
}

const rawArgs = process.argv.slice(2);
const strict = rawArgs.includes("--strict");
const checkLibraries = rawArgs.includes("--check-libraries");
const updateBaseline = rawArgs.includes("--update-baseline");
const baseIdx = rawArgs.indexOf("--baseline");
const baselinePath = baseIdx >= 0 ? path.resolve(REPO_ROOT, rawArgs[baseIdx + 1]) : null;
const targets = rawArgs.filter(
  (a, idx) => !a.startsWith("--") && (baseIdx < 0 || idx !== baseIdx + 1),
);

const scanTargets =
  targets.length > 0
    ? targets
    : [
        "plugins",
        "packages/server/src/auth/plugin.ts",
        "packages/server/src/auth/token-plugin.ts",
        "packages/server/src/agent-loop/plugin.ts",
        "packages/server/src/web-shell/plugin.ts",
      ];

const files = [];
for (const t of scanTargets) collectTsFiles(t, files);

const allViolations = [];
for (const f of files) allViolations.push(...scanPluginFile(f));

const libraryEdges = checkLibraries ? scanLibraryCrossImports() : null;

if (updateBaseline && baselinePath) {
  const doc = {
    pluginViolations: [...new Set(allViolations.map((v) => v.key))].sort(),
    ...(libraryEdges ? { libraryEdges } : {}),
  };
  fs.writeFileSync(baselinePath, JSON.stringify(doc, null, 2) + "\n", "utf8");
  console.log(`Wrote baseline to ${path.relative(REPO_ROOT, baselinePath)}`);
  process.exit(0);
}

let regressions = allViolations;
const libRegressions = [];
if (baselinePath && fs.existsSync(baselinePath)) {
  const base = JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  const allowedKeys = new Set(base.pluginViolations ?? []);
  regressions = allViolations.filter((v) => !allowedKeys.has(v.key));
  if (libraryEdges && base.libraryEdges) {
    for (const [edge, count] of Object.entries(libraryEdges)) {
      const prev = base.libraryEdges[edge] ?? 0;
      if (count > prev) libRegressions.push({ edge, prev, count });
    }
  }
}

console.log(
  `Scanned ${files.length} plugin source files: ${allViolations.length} total violation(s), ${regressions.length} new/unbaselined.`,
);
for (const v of regressions) {
  console.log(`  [${v.rule}] ${v.file}:${v.line}:${v.col} -> ${v.specifier}`);
  console.log(`      hint: ${v.hint}`);
}
if (libraryEdges) {
  const totalLib = Object.values(libraryEdges).reduce((a, b) => a + b, 0);
  console.log(
    `Scanned library/* cross-imports: ${Object.keys(libraryEdges).length} edge pairs, ${totalLib} total value imports (${libRegressions.length} regressions).`,
  );
  for (const r of libRegressions) {
    console.log(`  [library-edge-regression] ${r.edge}: ${r.prev} -> ${r.count}`);
  }
}

if (strict && (regressions.length > 0 || libRegressions.length > 0)) {
  process.exit(1);
}
