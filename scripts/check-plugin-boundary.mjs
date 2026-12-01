#!/usr/bin/env node
/**
 * Blacklist-based Pure-DI Plugin & Library Boundary Checker (TS AST).
 *
 * Design principles:
 *  - Blacklist + owner exemptions (never false-positives on normal third-party bundled deps,
 *    or on a module that OWNS the capability such as HttpModule importing `hono`).
 *  - Always allows `import type` / `export type` (zero runtime coupling).
 *  - One runtime-specifier visitor feeds every rule: static imports and re-exports that carry
 *    runtime meaning, dynamic `import(...)` and `require(...)`, string literal or template.
 *  - Relative specifiers resolve to the workspace package that owns the target file, so
 *    `../../library/http/src/x.js` is judged exactly like the package specifier would be.
 *  - Enforces:
 *      1. `no-direct-hono`: plugins must obtain routers/HTTP helpers from injected HttpModule.
 *      2. `no-direct-library-import`: plugins must not value-import private `@prismshadow/penguin-library-*`
 *         packages (CLI halves temporarily exempt `@prismshadow/penguin-library-cli`).
 *      3. `no-cross-plugin-import`: plugins must not value-import another `@penguinharness/*` plugin.
 *      4. `no-direct-server-import`: plugins must not value-import `@prismshadow/penguin-server` internals
 *         (official public surfaces `@prismshadow/penguin-server/api` and `/plugin` are exempted).
 *      5. `no-direct-resources-claim`: plugins must not call `resources.claim(...)` on what the
 *         DI `setup()` parameter handed them (`ctx.resources`, a destructured `resources`, or a
 *         local alias of either) — objects that merely happen to carry a `resources.claim`
 *         property are not this rule's.
 *  - Optional `--check-libraries`: also audits cross-package value imports across `library/*`.
 *  - `--baseline <file>` / `--update-baseline`: ratchet mode. A baseline must carry
 *    `libraryEdges` (a plain object) or the check refuses it rather than silently skipping the
 *    library audit, and every scanned edge count must EQUAL the baseline's — growth fails and
 *    a removed import fails too, so ratcheting down needs an explicit `--update-baseline`.
 *  - `--base-ref <git-ref>`: compare the baseline file against the one at a git ref (a PR's
 *    target branch, `origin/main` in CI) and refuse any edge whose count grew or appeared and
 *    any plugin violation added. A ref or file that does not exist there is reported and
 *    skipped, so the first run against a branch without a baseline still passes.
 *
 * Usage:
 *   node scripts/check-plugin-boundary.mjs [--strict] [--check-libraries] [--baseline <json>]
 *     [--update-baseline] [--base-ref <git-ref>] [targets...]
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const require = createRequire(path.join(REPO_ROOT, "package.json"));
const ts = require("typescript");

const RUNTIME_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const DECLARATION_EXTENSIONS = new Set([".d.ts", ".d.mts", ".d.cts"]);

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

/** The specifier kinds the AST visitor reports, for tests and callers that care. */
const SPECIFIER_KINDS = {
  IMPORT: "import",
  EXPORT: "export",
  DYNAMIC_IMPORT: "import()",
  REQUIRE: "require()",
};

/**
 * Whether the node carrying a module specifier text is a runtime one: a string literal or a
 * template literal without substitutions. A template with substitutions is not a static
 * specifier and cannot be judged.
 */
function isLiteralSpecifier(node) {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

/**
 * Whether an import declaration carries no runtime binding: `import type ...`, or a named
 * clause whose every element is type-only. A bare `import "x"` or a default/namespace import
 * runs the module.
 */
function importIsTypeOnly(node) {
  const clause = node.importClause;
  if (clause === undefined) return false;
  if (clause.isTypeOnly) return true;
  return (
    clause.name === undefined &&
    clause.namedBindings !== undefined &&
    ts.isNamedImports(clause.namedBindings) &&
    clause.namedBindings.elements.length > 0 &&
    clause.namedBindings.elements.every((el) => el.isTypeOnly)
  );
}

/**
 * Whether an export declaration's every named export is type-only. An export with no clause
 * (`export * from "x"`) runs the module.
 */
function exportIsTypeOnly(node) {
  return Boolean(
    node.exportClause &&
    ts.isNamedExports(node.exportClause) &&
    node.exportClause.elements.length > 0 &&
    node.exportClause.elements.every((el) => el.isTypeOnly),
  );
}

/**
 * ONE visitor over a source file's runtime module specifiers. Reports every import or
 * re-export that carries runtime meaning (an all-type-only clause is skipped), plus dynamic
 * `import(...)` and `require(...)`, with the literal text and the node for position reports.
 * The plugin scan and the library scan both walk through here, so a rule can never see a form
 * the other misses.
 */
function collectRuntimeSpecifiers(sf) {
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && isLiteralSpecifier(node.moduleSpecifier)) {
      if (!importIsTypeOnly(node)) {
        found.push({ kind: SPECIFIER_KINDS.IMPORT, spec: node.moduleSpecifier.text, node });
      }
    } else if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier !== undefined &&
      isLiteralSpecifier(node.moduleSpecifier)
    ) {
      if (!exportIsTypeOnly(node)) {
        found.push({ kind: SPECIFIER_KINDS.EXPORT, spec: node.moduleSpecifier.text, node });
      }
    }
    if (ts.isCallExpression(node)) {
      const arg0 = node.arguments[0];
      const callee = node.expression;
      const dynamicImport = callee.kind === ts.SyntaxKind.ImportKeyword;
      const cjsRequire = ts.isIdentifier(callee) && callee.text === "require";
      if ((dynamicImport || cjsRequire) && arg0 !== undefined && isLiteralSpecifier(arg0)) {
        found.push({
          kind: dynamicImport ? SPECIFIER_KINDS.DYNAMIC_IMPORT : SPECIFIER_KINDS.REQUIRE,
          spec: arg0.text,
          node,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/**
 * The workspace package that owns a repo-relative directory: `plugins/<name>`,
 * `library/<name>`, or `packages/<name>`, or null when the path reaches none of them.
 */
function ownerRootOf(repoRelPosix) {
  const m = repoRelPosix.match(/^(plugins|library|packages)\/([^/]+)(\/|$)/);
  return m ? { area: m[1], name: m[2] } : null;
}

/**
 * A relative specifier, judged as the package specifier it reaches: the target file is
 * resolved from the importing file, mapped to its owning workspace root, and named the way
 * the blacklist names packages — `@penguinharness/<plugin>`, `@prismshadow/penguin-library-<lib>`,
 * or `@prismshadow/penguin-server[/...]` with the official public faces kept intact (a path
 * under `packages/server/src/api/` or `/src/plugin/` reads as its face). A target no rule
 * names (packages/core, a repo-external path) answers null and is skipped.
 */
function specifierOfRelativeTarget(importerRel, spec) {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const resolvedPosix = path
    .relative(REPO_ROOT, path.resolve(path.dirname(path.join(REPO_ROOT, importerRel)), spec))
    .split(path.sep)
    .join("/");
  const owner = ownerRootOf(resolvedPosix);
  if (owner === null) return null;
  if (owner.area === "plugins") return `@penguinharness/${owner.name}`;
  if (owner.area === "library") return `@prismshadow/penguin-library-${owner.name}`;
  if (owner.name !== "server") return null;
  const inServer = resolvedPosix.slice("packages/server/".length);
  if (inServer.startsWith("src/api/") || inServer.startsWith("src/plugin/")) {
    return inServer.startsWith("src/api/")
      ? "@prismshadow/penguin-server/api"
      : "@prismshadow/penguin-server/plugin";
  }
  return `@prismshadow/penguin-server/${inServer.replace(/\.[cm]?[jt]sx?$/, "")}`;
}

/**
 * Every runtime specifier a file reaches, each with the specifier text the rules judge: a
 * package one as written, a relative one as the package its target file belongs to.
 */
function runtimeSpecifiersOf(sf, rel) {
  return collectRuntimeSpecifiers(sf).map(({ kind, spec, node }) => ({
    kind,
    node,
    spec: specifierOfRelativeTarget(rel, spec) ?? spec,
  }));
}

/** Script kind for a source file, so `.cts`/`.cjs` parse as CommonJS and JSX as TSX/JSX. */
function scriptKindOf(absPath) {
  if (absPath.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (absPath.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (absPath.endsWith(".cts") || absPath.endsWith(".cjs")) return ts.ScriptKind.TS;
  return ts.ScriptKind.TS;
}

function collectFiles(targetPath, out) {
  const full = path.resolve(REPO_ROOT, targetPath);
  if (!fs.existsSync(full)) return;
  const st = fs.statSync(full);
  if (st.isFile()) {
    const ext = path.extname(full);
    // `.d.ts`/`.d.mts`/`.d.cts` carry types only; everything else with a runtime extension is
    // executable source the boundary applies to.
    if (RUNTIME_EXTENSIONS.has(ext) && !DECLARATION_EXTENSIONS.has(path.basename(full))) {
      out.push(full);
    }
    return;
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    // Hidden dirs (a worktree's .git, a stray .venv) are not source trees either.
    if (
      entry.name.startsWith(".") ||
      entry.name === "node_modules" ||
      entry.name === "dist" ||
      entry.name === "test"
    ) {
      continue;
    }
    collectFiles(path.join(full, entry.name), out);
  }
}

/** Whether a scanned file name is a test-spec file (`*.test.*`, `*.spec.*`) rather than runtime code. */
function isTestSpecFile(absPath) {
  return /\.test\.|\.spec\./.test(absPath.replace(/\\/g, "/"));
}

/**
 * The `resources.claim(...)` receivers a setup method's parameter reaches: the parameter
 * itself (`setup(ctx)` → `ctx.resources.claim`), its destructured `resources` binding
 * (`setup({ resources })` → `resources.claim`), and every `const` alias either picks up
 * inside the method body (`const r = ctx.resources` → `r.claim`).
 */
function resourcesRootsOfSetup(setup) {
  const param = setup.parameters[0]?.name;
  const roots = new Set();
  if (param === undefined) return roots;
  const track = (text) => {
    if (text !== undefined) roots.add(text);
  };
  const walk = (node) => {
    // `setup(ctx)` tracks the context's name, so `ctx.resources.claim(...)` reads off it; a
    // destructured `setup({ resources })` tracks the binding directly.
    if (ts.isIdentifier(param)) {
      track(param.text);
    } else if (ts.isObjectBindingPattern(param)) {
      for (const element of param.elements) {
        if (ts.isIdentifier(element.name)) track(element.name.text);
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      const initText = node.initializer.getText();
      if (ts.isIdentifier(node.name)) {
        // `const r = ctx.resources` (and `const r = resources`): the alias reaches what the
        // tracked expression reaches.
        if (roots.has(initText)) track(node.name.text);
        if (
          ts.isPropertyAccessExpression(node.initializer) &&
          roots.has(node.initializer.expression.getText()) &&
          node.initializer.name.text === "resources"
        ) {
          track(node.name.text);
        }
      } else if (ts.isObjectBindingPattern(node.name)) {
        // `const { resources } = ctx` and `const { claim } = ctx.resources`: every bound name
        // reaches what the tracked expression reaches.
        if (roots.has(initText)) {
          for (const element of node.name.elements) {
            if (ts.isIdentifier(element.name)) track(element.name.text);
          }
        }
      }
    }
    ts.forEachChild(node, walk);
  };
  if (setup.body !== undefined && ts.isBlock(setup.body)) walk(setup.body);
  return roots;
}

/**
 * Whether a call expression's callee reaches into a tracked resources object:
 * `x.claim(...)`, `x["claim"](...)`, `ctx.resources.claim(...)`, and aliases of each.
 */
function claimReceiverOf(call, roots) {
  const callee = call.expression;
  let name = null;
  let receiver = null;
  if (ts.isPropertyAccessExpression(callee)) {
    name = callee.name.text;
    receiver = callee.expression;
  } else if (ts.isElementAccessExpression(callee) && ts.isStringLiteral(callee.argument)) {
    name = callee.argument.text;
    receiver = callee.expression;
  }
  if (name !== "claim" || receiver === null) return null;
  const receiverText = receiver.getText();
  return roots.has(receiverText) ? receiverText : null;
}

function scanFile(absPath) {
  const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
  const code = fs.readFileSync(absPath, "utf8");
  const sf = ts.createSourceFile(
    absPath,
    code,
    ts.ScriptTarget.Latest,
    true,
    scriptKindOf(absPath),
  );
  const violations = [];

  const posOf = (node) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    return { line: line + 1, col: character + 1 };
  };

  for (const { spec, node } of runtimeSpecifiersOf(sf, rel)) {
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
  }

  // `no-direct-resources-claim`: only what the DI setup() handed over. Each setup method in
  // the file is walked with its own parameter, so an unrelated object carrying a
  // `.resources.claim` property somewhere else in the file is not this rule's.
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "setup") {
      const roots = resourcesRootsOfSetup(node);
      const findClaims = (inner) => {
        if (ts.isCallExpression(inner)) {
          const receiver = claimReceiverOf(inner, roots);
          if (receiver !== null) {
            const { line, col } = posOf(inner);
            violations.push({
              key: `no-direct-resources-claim|${rel}|${receiver}.claim`,
              file: rel,
              line,
              col,
              rule: "no-direct-resources-claim",
              specifier: `${receiver}.claim`,
              hint: "Do not reach into the DI context's resources.claim() directly from a plugin; declare a DI @Use() dependency or slot.",
            });
          }
        }
        ts.forEachChild(inner, findClaims);
      };
      if (node.body !== undefined && ts.isBlock(node.body)) findClaims(node.body);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return violations;
}

/**
 * Cross-package value imports across `library/*`, as edge counts (`from->to`). Runs through
 * the same runtime-specifier visitor as the plugin scan, so re-exports, dynamic imports,
 * `require(...)` and relative specifiers that cross a package line all count.
 */
function collectLibraryEdges() {
  const files = [];
  collectFiles("library", files);
  const counts = {};
  for (const absPath of files) {
    const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
    const fromLib = libraryNameOf(rel);
    if (!fromLib) continue;
    const code = fs.readFileSync(absPath, "utf8");
    const sf = ts.createSourceFile(
      absPath,
      code,
      ts.ScriptTarget.Latest,
      true,
      scriptKindOf(absPath),
    );
    for (const { spec } of runtimeSpecifiersOf(sf, rel)) {
      const m = spec.match(/^@prismshadow\/penguin-library-([^/]+)/);
      if (m && m[1] !== fromLib) {
        const edge = `${fromLib}->${m[1]}`;
        counts[edge] = (counts[edge] ?? 0) + 1;
      }
    }
  }
  return counts;
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBaseline(baselinePath) {
  let raw;
  try {
    raw = fs.readFileSync(baselinePath, "utf8");
  } catch {
    return { error: `baseline file not found: ${path.relative(REPO_ROOT, baselinePath)}` };
  }
  try {
    return { base: JSON.parse(raw) };
  } catch {
    return { error: `baseline is not valid JSON: ${path.relative(REPO_ROOT, baselinePath)}` };
  }
}

function baselineLibraryEdges(base) {
  const edges = base?.libraryEdges;
  if (!isPlainObject(edges)) {
    return {
      error:
        "baseline carries no `libraryEdges` object — with --baseline the library audit must not be silently disabled; run --update-baseline to write one",
    };
  }
  for (const [edge, count] of Object.entries(edges)) {
    if (!Number.isInteger(count) || count < 0) {
      return { error: `baseline library edge '${edge}' is not a non-negative integer` };
    }
  }
  return { edges };
}

/**
 * The baseline file at a git ref, or null when the ref or the file is not there (a branch the
 * baseline predates): the caller reports the skip instead of failing the run.
 */
function baselineAtRef(ref, baselinePath) {
  const rel = path.relative(process.cwd(), baselinePath).split(path.sep).join("/");
  try {
    const raw = execFileSync("git", ["show", `${ref}:${rel}`], {
      encoding: "utf8",
      cwd: process.cwd(),
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function ratchetAgainstBaseRef(headBase, refBase, ref) {
  const problems = [];
  const refEdges = isPlainObject(refBase?.libraryEdges) ? refBase.libraryEdges : {};
  const headEdges = isPlainObject(headBase?.libraryEdges) ? headBase.libraryEdges : {};
  for (const [edge, count] of Object.entries(headEdges)) {
    const prev = refEdges[edge] ?? 0;
    if (count > prev) {
      problems.push(
        `baseline edge '${edge}' grew above ${ref}: ${prev} -> ${count} (ratchets only shrink)`,
      );
    }
  }
  const headViolations = Array.isArray(headBase?.pluginViolations) ? headBase.pluginViolations : [];
  const refViolations = Array.isArray(refBase?.pluginViolations) ? refBase.pluginViolations : [];
  for (const key of headViolations) {
    if (!refViolations.includes(key)) {
      problems.push(`plugin violation '${key}' is not in ${ref}'s baseline (must stay zero)`);
    }
  }
  return problems;
}

function die(message) {
  console.error(`check-plugin-boundary: ${message}`);
  process.exit(1);
}

function run(argv) {
  const strict = argv.includes("--strict");
  const checkLibraries = argv.includes("--check-libraries");
  const updateBaseline = argv.includes("--update-baseline");
  const baseIdx = argv.indexOf("--baseline");
  const baseRefIdx = argv.indexOf("--base-ref");
  // `--baseline` missing its value dies below; `--base-ref` alone defaults to the repo's own
  // baseline, which is what CI compares.
  const baselineArg =
    baseIdx >= 0
      ? argv[baseIdx + 1]
      : baseRefIdx >= 0
        ? "scripts/plugin-boundary-baseline.json"
        : null;
  const baselinePath = baselineArg !== null ? path.resolve(REPO_ROOT, baselineArg) : null;
  const baseRef = baseRefIdx >= 0 ? argv[baseRefIdx + 1] : null;
  if (needsValue(argv, baseIdx) || needsValue(argv, baseRefIdx)) {
    die(`--${baseIdx >= 0 ? "baseline" : "base-ref"} needs a value`);
  }
  const targets = argv.filter(
    (a, idx) =>
      !a.startsWith("--") &&
      (baseIdx < 0 || idx !== baseIdx + 1) &&
      (baseRefIdx < 0 || idx !== baseRefIdx + 1),
  );

  // A target typed on the command line that does not exist must be said, not scanned as zero
  // (a missing directory yields no files and the scan below would answer 0 violations).
  if (targets.length > 0) {
    const missing = targets.filter((t) => !fs.existsSync(path.resolve(REPO_ROOT, t)));
    if (missing.length > 0) die(`target does not exist: ${missing.join(", ")}`);
  }

  const scanTargets =
    targets.length > 0
      ? targets
      : [
          // The whole plugin tree, and the server-side plugin modules the tree carries (the
          // auth L0 adapter's assembly).
          "plugins",
          "packages/server/src/auth/service.ts",
        ];

  const files = [];
  for (const t of scanTargets) collectFiles(t, files);
  // An explicit target that resolves to nothing is a mistake worth dying on: a scan that
  // silently covered zero files would exit 0 over whatever the tree carries.
  if (targets.length > 0 && files.length === 0) {
    die(
      `no files scanned — target does not exist or holds no runtime source: ${targets.join(", ")}`,
    );
  }
  const scanned = files.filter((f) => !isTestSpecFile(f));

  const allViolations = [];
  for (const f of scanned) allViolations.push(...scanFile(f));

  const libraryEdges = checkLibraries || baselinePath !== null ? collectLibraryEdges() : null;

  if (updateBaseline && baselinePath) {
    const doc = {
      pluginViolations: [...new Set(allViolations.map((v) => v.key))].sort(),
      ...(libraryEdges !== null ? { libraryEdges } : {}),
    };
    fs.writeFileSync(baselinePath, JSON.stringify(doc, null, 2) + "\n", "utf8");
    console.log(`Wrote baseline to ${path.relative(REPO_ROOT, baselinePath)}`);
    process.exit(0);
  }

  let regressions = allViolations;
  const libRegressions = [];
  let headBaseline = null;
  if (baselinePath !== null) {
    const read = readBaseline(baselinePath);
    if (read.error !== undefined) die(read.error);
    headBaseline = read.base;
    const edges = baselineLibraryEdges(headBaseline);
    if (edges.error !== undefined) die(edges.error);
    const allowedKeys = new Set(headBaseline.pluginViolations ?? []);
    regressions = allViolations.filter((v) => !allowedKeys.has(v.key));
    if (libraryEdges !== null) {
      for (const [edge, count] of Object.entries(libraryEdges)) {
        const prev = edges.edges[edge] ?? 0;
        if (count > prev) {
          libRegressions.push({ edge, prev, count, kind: "growth" });
        } else if (count < prev) {
          libRegressions.push({ edge, prev, count, kind: "shrink" });
        }
      }
      for (const edge of Object.keys(edges.edges)) {
        if (libraryEdges[edge] === undefined) {
          libRegressions.push({ edge, prev: edges.edges[edge], count: 0, kind: "shrink" });
        }
      }
    }
  }

  console.log(
    `Scanned ${scanned.length} plugin source files: ${allViolations.length} total violation(s), ${regressions.length} new/unbaselined.`,
  );
  for (const v of regressions) {
    console.log(`  [${v.rule}] ${v.file}:${v.line}:${v.col} -> ${v.specifier}`);
    console.log(`      hint: ${v.hint}`);
  }
  if (libraryEdges !== null) {
    const totalLib = Object.values(libraryEdges).reduce((a, b) => a + b, 0);
    console.log(
      `Scanned library/* cross-imports: ${Object.keys(libraryEdges).length} edge pairs, ${totalLib} total value imports (${libRegressions.filter((r) => r.kind === "growth").length} regressions, ${libRegressions.filter((r) => r.kind === "shrink").length} ratchet updates due).`,
    );
    for (const r of libRegressions) {
      if (r.kind === "growth") {
        console.log(`  [library-edge-regression] ${r.edge}: ${r.prev} -> ${r.count}`);
      } else {
        console.log(
          `  [library-edge-ratchet] ${r.edge}: baseline ${r.prev}, scanned ${r.count} — run --update-baseline to lower the ceiling`,
        );
      }
    }
  }

  if (baseRef !== null && baselinePath !== null && headBaseline !== null) {
    const refBase = baselineAtRef(baseRef, baselinePath);
    if (refBase === null) {
      console.log(
        `No baseline at '${baseRef}' — skipping the base-ref comparison (first run on a branch without one).`,
      );
    } else {
      const ratchet = ratchetAgainstBaseRef(headBaseline, refBase, baseRef);
      for (const problem of ratchet) console.log(`  [base-ref-ratchet] ${problem}`);
      if (ratchet.length > 0) process.exit(1);
    }
  }

  if (strict && (regressions.length > 0 || libRegressions.length > 0)) {
    process.exit(1);
  }
}

/** Whether a `--flag value` pair's value slot actually holds a value (not another flag). */
function needsValue(argv, idx) {
  return idx >= 0 && (idx + 1 >= argv.length || argv[idx + 1].startsWith("--"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2));
}

export {
  BLACKLIST,
  SPECIFIER_KINDS,
  collectFiles,
  collectLibraryEdges,
  collectRuntimeSpecifiers,
  isPlainObject,
  runtimeSpecifiersOf,
  scanFile,
  specifierOfRelativeTarget,
};
