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
 *    target branch or the exact base commit in CI) and refuse any edge whose count grew or
 *    appeared and any plugin violation added. The ref is verified to name a commit and the
 *    file's absence there is confirmed with `git ls-tree --name-only` (exit 0, empty output)
 *    before the comparison is skipped (a branch the baseline predates); a present-but-corrupt
 *    baseline or an unknown ref fails the run. Plugin violations stay zero either way.
 *  - `--update-baseline` and `--base-ref` do not combine: writing is about this checkout, the
 *    ratchet is about a ref.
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
  IMPORT_EQUALS: "import = require()",
  MODULE_REQUIRE: "module.require()",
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
 * re-export that carries runtime meaning (an all-type-only clause is skipped), the CommonJS
 * forms — `require(...)`, `import x = require("...")` and `module.require("...")` — plus
 * dynamic `import(...)`, with the literal text and the node for position reports. The plugin
 * scan and the library scan both walk through here, so a rule can never see a form the other
 * misses.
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
    } else if (
      // `import x = require("...")`: runtime loading unless declared type-only, and only an
      // external module reference (an entity name names a local alias, not a module).
      ts.isImportEqualsDeclaration(node) &&
      !node.isTypeOnly &&
      ts.isExternalModuleReference(node.moduleReference) &&
      isLiteralSpecifier(node.moduleReference.expression)
    ) {
      found.push({
        kind: SPECIFIER_KINDS.IMPORT_EQUALS,
        spec: node.moduleReference.expression.text,
        node,
      });
    }
    if (ts.isCallExpression(node)) {
      const arg0 = node.arguments[0];
      const callee = node.expression;
      const dynamicImport = callee.kind === ts.SyntaxKind.ImportKeyword;
      const cjsRequire = ts.isIdentifier(callee) && callee.text === "require";
      // `module.require("...")` — CommonJS's own loader call, not a local named `require`.
      const moduleRequire =
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "module" &&
        callee.name.text === "require";
      if (
        (dynamicImport || cjsRequire || moduleRequire) &&
        arg0 !== undefined &&
        isLiteralSpecifier(arg0)
      ) {
        found.push({
          kind: dynamicImport
            ? SPECIFIER_KINDS.DYNAMIC_IMPORT
            : moduleRequire
              ? SPECIFIER_KINDS.MODULE_REQUIRE
              : SPECIFIER_KINDS.REQUIRE,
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
 * The public entry files of `packages/server`, read off its package.json `exports`: each
 * subpath's `import` target points at a built `dist/.../*.js`, whose source is the
 * `src/.../*.ts` a relative import resolves to (`./api` → `src/api/types.ts`, `./plugin` →
 * `src/plugin/index.ts`). Only these exact files read as the official faces — a relative
 * import that lands on any other server file is an internal one and is judged as such.
 */
function serverPublicEntries() {
  const faces = new Map();
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "packages/server/package.json"), "utf8"));
  } catch {
    return faces;
  }
  for (const [sub, target] of Object.entries(pkg.exports ?? {})) {
    const t = typeof target === "string" ? target : (target?.import ?? target?.default);
    if (typeof t !== "string" || !t.startsWith("./dist/") || !t.endsWith(".js")) continue;
    const src = `packages/server/src/${t.slice("./dist/".length, -".js".length)}.ts`;
    faces.set(
      src,
      sub === "."
        ? "@prismshadow/penguin-server"
        : `@prismshadow/penguin-server${sub.replace(/^\.\//, "/")}`,
    );
  }
  return faces;
}
const SERVER_PUBLIC_ENTRIES = serverPublicEntries();
/** The specifier texts the exports map answers with — names no unexported file may share. */
const SERVER_PUBLIC_FACE_SPECS = new Set(SERVER_PUBLIC_ENTRIES.values());

/**
 * The file a relative specifier resolves to: the target as written (a real `.ts`/`.js` file),
 * with TypeScript's extension rewriting (a `.js`/`.mjs`/`.cjs` specifier names a
 * `.ts`/`.tsx`/`.mts`/`.cts` source), an appended extension, or a directory's index. null
 * when nothing on disk answers — the caller then judges the import un-resolved rather than
 * handing it an exemption.
 */
function resolveRelativeTargetFile(importerRel, spec) {
  const base = path.resolve(path.dirname(path.join(REPO_ROOT, importerRel)), spec);
  const candidates = [];
  if (path.extname(base) !== "") candidates.push(base);
  const stem = base.slice(0, -path.extname(base).length || undefined);
  for (const ext of ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]) {
    candidates.push(`${stem}.${ext}`);
  }
  for (const ext of ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]) {
    candidates.push(path.join(base, `index.${ext}`));
  }
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

/**
 * A relative specifier, judged as the package specifier it reaches: the target file is
 * resolved from the importing file, mapped to its owning workspace root, and named the way
 * the blacklist names packages — `@penguinharness/<plugin>`, `@prismshadow/penguin-library-<lib>`,
 * or `@prismshadow/penguin-server[/...]`. Under `packages/server` only the exact public entry
 * files read as their faces; every other server file — a loader, a helper beside the face, a
 * top-level file whose name merely looks like a subpath — resolves to a private specifier the
 * blacklist matches, never a face's name. A target no rule names (packages/core,
 * a repo-external path) answers null and is skipped.
 */
function specifierOfRelativeTarget(importerRel, spec) {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const importerAbs = path.join(REPO_ROOT, importerRel);
  const resolvedAbs =
    resolveRelativeTargetFile(importerRel, spec) ?? path.resolve(path.dirname(importerAbs), spec);
  const resolvedPosix = path.relative(REPO_ROOT, resolvedAbs).split(path.sep).join("/");
  const owner = ownerRootOf(resolvedPosix);
  if (owner === null) return null;
  if (owner.area === "plugins") return `@penguinharness/${owner.name}`;
  if (owner.area === "library") return `@prismshadow/penguin-library-${owner.name}`;
  if (owner.name !== "server") return null;
  const face = SERVER_PUBLIC_ENTRIES.get(resolvedPosix);
  if (face !== undefined) return face;
  const inServer = resolvedPosix.slice("packages/server/".length);
  if (inServer === "src/index.ts") return "@prismshadow/penguin-server";
  const stripped = inServer.replace(/\.(?:[cm]?tsx?|[cm]?jsx?)$/, "");
  // A file the exports map does not name is an internal one, and its specifier must never
  // read as a face: where stripping the extension would turn the path into a face's name —
  // `packages/server/plugin.ts` beside the real `src/plugin/index.ts` — the extension stays,
  // so an unexported file cannot masquerade as the surface it did not export.
  if (!SERVER_PUBLIC_FACE_SPECS.has(`@prismshadow/penguin-server/${stripped}`)) {
    return `@prismshadow/penguin-server/${stripped}`;
  }
  return `@prismshadow/penguin-server/${
    /\.(?:[cm]?tsx?|[cm]?jsx?)$/.test(inServer) ? inServer : `${stripped}.ts`
  }`;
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
    out.push(full);
    return;
  }
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    // Hidden dirs (a worktree's .git, a stray .venv) are not source trees either.
    if (
      entry.name.startsWith(".") ||
      entry.name === "node_modules" ||
      entry.name === "dist" ||
      entry.name === "test" ||
      entry.name === "__tests__"
    ) {
      continue;
    }
    collectFiles(path.join(full, entry.name), out);
  }
}

/**
 * Whether a file is runtime source the boundary applies to: a runtime extension that is
 * neither a declaration (`.d.ts`/`.d.mts`/`.d.cts` carry types only) nor a test spec
 * (`*.test.*`, `*.spec.*`, or anything under a `test/` or `__tests__/` directory, judged
 * against the repository-relative path — a checkout that itself sits under a `/test/`
 * directory does not filter its own sources away). The plugin scan and the library scan both
 * go through here, so neither counts what the other skips.
 */
function isRuntimeSourceFile(absPath, repoRoot = REPO_ROOT) {
  // All path-based test filters are evaluated against the repository-relative path so a
  // checkout living under a parent directory like /tmp/plugin.test.checkout/ or /test/ never
  // filters out its own runtime sources.
  const rel = path.relative(repoRoot, absPath).split(path.sep).join("/");
  if (!RUNTIME_EXTENSIONS.has(path.extname(rel))) return false;
  if (/\.(?:d\.[cm]?ts)$/.test(rel)) return false;
  if (/\.test\.|\.spec\./.test(rel)) return false;
  return !/(?:^|\/)(?:test|__tests__)\//.test(rel);
}

/**
 * What a name is known to hold inside a setup method's scopes: the DI context itself, the
 * resources object the context handed over, the bare `claim` function, or something opaque —
 * a binding the tracking deliberately knows nothing about (an unrelated destructured field,
 * a nested function's own parameter), which must never match.
 */
/**
 * Monotonic bitmask of what a binding in `setup(ctx)` may hold at runtime:
 * - `CONTEXT` (1): the `setup(ctx)` parameter itself
 * - `RESOURCES` (2): `ctx.resources` (or an alias)
 * - `CLAIM` (4): `ctx.resources.claim` (or an alias)
 * Joining (`|`) across branches and nested functions ensures a deferred closure or mutually
 * exclusive branch can never erase an outer tracked alias, while a synchronous IIFE or branch
 * assigning `ctx.resources` still propagates outward.
 */
const BINDING = {
  OPAQUE: 0,
  CONTEXT: 1,
  RESOURCES: 2,
  CLAIM: 4,
};

function unwrapExpr(expr) {
  let cur = expr;
  while (
    ts.isParenthesizedExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isTypeAssertionExpression(cur) ||
    ts.isNonNullExpression(cur) ||
    ts.isSatisfiesExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

function bindingPropertyOf(element) {
  const prop = element.propertyName;
  if (prop === undefined) return ts.isIdentifier(element.name) ? element.name.text : undefined;
  return ts.isIdentifier(prop) || ts.isStringLiteral(prop) ? prop.text : undefined;
}

function bindingKindOfExpression(expr, lookup) {
  const e = unwrapExpr(expr);
  if (ts.isIdentifier(e)) return lookup(e.text);
  let name = null;
  let receiver = null;
  if (ts.isPropertyAccessExpression(e)) {
    name = e.name.text;
    receiver = e.expression;
  } else if (ts.isElementAccessExpression(e) && ts.isStringLiteral(e.argumentExpression)) {
    name = e.argumentExpression.text;
    receiver = e.expression;
  }
  if (name === null || receiver === null) return BINDING.OPAQUE;
  const receiverMask = bindingKindOfExpression(receiver, lookup);
  let out = BINDING.OPAQUE;
  if ((receiverMask & BINDING.CONTEXT) !== 0 && name === "resources") out |= BINDING.RESOURCES;
  if ((receiverMask & BINDING.RESOURCES) !== 0 && name === "claim") out |= BINDING.CLAIM;
  return out;
}

function collectLexicalNames(pattern, out) {
  if (ts.isIdentifier(pattern)) {
    out.add(pattern.text);
  } else if (ts.isObjectBindingPattern(pattern) || ts.isArrayBindingPattern(pattern)) {
    for (const el of pattern.elements) {
      if (ts.isBindingElement(el)) collectLexicalNames(el.name, out);
    }
  }
}

function predeclareBlockLexicals(statements, declareLocal) {
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      const flags = stmt.declarationList.flags;
      if ((flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0) {
        const names = new Set();
        for (const d of stmt.declarationList.declarations) collectLexicalNames(d.name, names);
        for (const n of names) declareLocal(n);
      }
    } else if (
      (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) &&
      stmt.name !== undefined
    ) {
      declareLocal(stmt.name.text);
    }
  }
}

function resourcesClaimCallsOf(setup) {
  const calls = [];
  const param = setup.parameters[0]?.name;
  if (param === undefined) return calls;

  // Each scope frame tracks its binding bitmasks (`map`) separately from names truly declared in
  // that frame (`locals`), so a nested function's temporary shadow of an outer variable is never
  // mistaken for a local declaration on a subsequent assignment.
  const scopes = [{ map: new Map(), locals: new Set(), isFn: true }];
  const lookup = (text) => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const mask = scopes[i].map.get(text);
      if (mask !== undefined) return mask;
    }
    return BINDING.OPAQUE;
  };
  const declare = (text, mask, hoisted = false, preserveExisting = false) => {
    if (text === undefined) return;
    if (hoisted) {
      for (let i = scopes.length - 1; i >= 0; i -= 1) {
        if (scopes[i].isFn) {
          scopes[i].locals.add(text);
          if (preserveExisting && scopes[i].map.has(text)) return;
          scopes[i].map.set(text, mask);
          return;
        }
      }
    }
    const top = scopes[scopes.length - 1];
    top.locals.add(text);
    if (preserveExisting && top.map.has(text)) return;
    top.map.set(text, mask);
  };
  const declarePattern = (
    name,
    mask,
    hoisted = false,
    preserveExisting = false,
    initExpr = null,
  ) => {
    if (ts.isIdentifier(name)) {
      declare(name.text, mask, hoisted, preserveExisting);
    } else if (ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        const prop = bindingPropertyOf(element);
        let next = BINDING.OPAQUE;
        if ((mask & BINDING.CONTEXT) !== 0 && prop === "resources") next |= BINDING.RESOURCES;
        if ((mask & BINDING.RESOURCES) !== 0 && prop === "claim") next |= BINDING.CLAIM;
        declarePattern(element.name, next, hoisted, preserveExisting);
      }
    } else if (ts.isArrayBindingPattern(name)) {
      const unwrapped = initExpr !== null ? unwrapExpr(initExpr) : null;
      const arrEls =
        unwrapped !== null && ts.isArrayLiteralExpression(unwrapped) ? unwrapped.elements : null;
      const resolved = name.elements.map((element, idx) => {
        if (!ts.isBindingElement(element)) return null;
        const elExpr =
          arrEls !== null && element.dotDotDotToken === undefined && idx < arrEls.length
            ? arrEls[idx]
            : null;
        const elMask =
          elExpr !== null && !ts.isOmittedExpression(elExpr) && !ts.isSpreadElement(elExpr)
            ? bindingKindOfExpression(elExpr, lookup)
            : BINDING.OPAQUE;
        return { name: element.name, elMask, elExpr };
      });
      for (const item of resolved) {
        if (item !== null) {
          declarePattern(item.name, item.elMask, hoisted, preserveExisting, item.elExpr);
        }
      }
    }
  };
  if (ts.isIdentifier(param)) {
    declare(param.text, BINDING.CONTEXT);
  } else if (ts.isObjectBindingPattern(param)) {
    for (const element of param.elements) {
      declarePattern(
        element.name,
        bindingPropertyOf(element) === "resources" ? BINDING.RESOURCES : BINDING.OPAQUE,
      );
    }
  }

  const isFunctionBoundary = (node) =>
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node);

  const isScopeBoundary = (node) =>
    ts.isBlock(node) ||
    isFunctionBoundary(node) ||
    ts.isCatchClause(node) ||
    ts.isCaseBlock(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node);

  const isVarDeclarationList = (list) =>
    ts.isVariableDeclarationList(list) &&
    (list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) === 0;

  const snapshotScopes = () => scopes.map((s) => new Map(s.map));
  const restoreScopes = (snap) => {
    for (let i = 0; i < snap.length && i < scopes.length; i += 1) {
      scopes[i].map = new Map(snap[i]);
    }
  };
  const joinInto = (acc) => {
    for (let i = 0; i < acc.length && i < scopes.length; i += 1) {
      for (const [k, v] of scopes[i].map.entries()) {
        if (v !== BINDING.OPAQUE) {
          acc[i].set(k, (acc[i].get(k) ?? BINDING.OPAQUE) | v);
        }
      }
    }
  };

  const currentFnFloor = () => {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      if (scopes[i].isFn) return i;
    }
    return 0;
  };

  const assignName = (text, mask) => {
    const fnFloor = currentFnFloor();
    for (let i = scopes.length - 1; i >= fnFloor; i -= 1) {
      if (scopes[i].locals.has(text)) {
        scopes[i].map.set(text, mask);
        return;
      }
    }
    if (fnFloor > 0) {
      scopes[fnFloor].map.set(text, mask);
      if (mask !== BINDING.OPAQUE) {
        for (let i = fnFloor - 1; i >= 0; i -= 1) {
          if (scopes[i].locals.has(text)) {
            scopes[i].map.set(text, (scopes[i].map.get(text) ?? BINDING.OPAQUE) | mask);
            return;
          }
        }
      }
      return;
    }
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      if (scopes[i].locals.has(text)) {
        scopes[i].map.set(text, mask);
        return;
      }
    }
    declare(text, mask, true);
  };

  const assignTarget = (lhs, mask, rhsExpr = null) => {
    const target = unwrapExpr(lhs);
    if (ts.isIdentifier(target)) {
      assignName(target.text, mask);
    } else if (ts.isObjectLiteralExpression(target)) {
      const writes = [];
      for (const prop of target.properties) {
        if (ts.isShorthandPropertyAssignment(prop)) {
          const propName = prop.name.text;
          let next = BINDING.OPAQUE;
          if ((mask & BINDING.CONTEXT) !== 0 && propName === "resources") next |= BINDING.RESOURCES;
          if ((mask & BINDING.RESOURCES) !== 0 && propName === "claim") next |= BINDING.CLAIM;
          writes.push(() => assignName(prop.name.text, next));
        } else if (ts.isPropertyAssignment(prop)) {
          const propName =
            ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
          let next = BINDING.OPAQUE;
          if ((mask & BINDING.CONTEXT) !== 0 && propName === "resources") next |= BINDING.RESOURCES;
          if ((mask & BINDING.RESOURCES) !== 0 && propName === "claim") next |= BINDING.CLAIM;
          writes.push(() => assignTarget(prop.initializer, next));
        } else if (ts.isSpreadAssignment(prop)) {
          writes.push(() => assignTarget(prop.expression, BINDING.OPAQUE));
        }
      }
      for (const w of writes) w();
    } else if (ts.isArrayLiteralExpression(target)) {
      const unwrapped = rhsExpr !== null ? unwrapExpr(rhsExpr) : null;
      const arrEls =
        unwrapped !== null && ts.isArrayLiteralExpression(unwrapped) ? unwrapped.elements : null;
      const resolved = target.elements.map((el, idx) => {
        if (ts.isSpreadElement(el))
          return { el: el.expression, elMask: BINDING.OPAQUE, elExpr: null };
        if (ts.isOmittedExpression(el)) return null;
        const elExpr = arrEls !== null && idx < arrEls.length ? arrEls[idx] : null;
        const elMask =
          elExpr !== null && !ts.isOmittedExpression(elExpr) && !ts.isSpreadElement(elExpr)
            ? bindingKindOfExpression(elExpr, lookup)
            : BINDING.OPAQUE;
        return { el, elMask, elExpr };
      });
      for (const item of resolved) {
        if (item !== null) assignTarget(item.el, item.elMask, item.elExpr);
      }
    }
  };

  const visit = (node) => {
    if (ts.isIfStatement(node)) {
      visit(node.expression);
      const before = snapshotScopes();
      const joined = snapshotScopes();
      visit(node.thenStatement);
      joinInto(joined);
      restoreScopes(before);
      if (node.elseStatement !== undefined) {
        visit(node.elseStatement);
        joinInto(joined);
      }
      restoreScopes(joined);
      return;
    }

    const pushed = isScopeBoundary(node);
    if (pushed) scopes.push({ map: new Map(), locals: new Set(), isFn: isFunctionBoundary(node) });

    if (ts.isBlock(node)) {
      predeclareBlockLexicals(node.statements, (name) =>
        declare(name, BINDING.OPAQUE, false, true),
      );
    } else if (ts.isCaseBlock(node)) {
      for (const clause of node.clauses) {
        predeclareBlockLexicals(clause.statements, (name) =>
          declare(name, BINDING.OPAQUE, false, true),
        );
      }
      const before = snapshotScopes();
      const joined = snapshotScopes();
      for (const clause of node.clauses) {
        restoreScopes(before);
        visit(clause);
        joinInto(joined);
      }
      restoreScopes(joined);
      scopes.pop();
      return;
    }

    if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      const list =
        node.initializer !== undefined && ts.isVariableDeclarationList(node.initializer)
          ? node.initializer
          : undefined;
      const hoisted = list !== undefined && isVarDeclarationList(list);
      for (const d of list?.declarations ?? []) {
        const preserveExisting = hoisted && ts.isForStatement(node) && d.initializer === undefined;
        declarePattern(
          d.name,
          d.initializer !== undefined
            ? bindingKindOfExpression(d.initializer, lookup)
            : BINDING.OPAQUE,
          hoisted,
          preserveExisting,
          d.initializer ?? null,
        );
      }
    }
    if (pushed && node !== setup && isFunctionBoundary(node)) {
      for (const p of node.parameters) declarePattern(p.name, BINDING.OPAQUE);
    }
    if (ts.isVariableDeclaration(node)) {
      const hoisted = node.parent !== undefined && isVarDeclarationList(node.parent);
      if (node.initializer !== undefined) {
        const initMask = bindingKindOfExpression(node.initializer, lookup);
        visit(node.initializer);
        declarePattern(node.name, initMask, hoisted, false, node.initializer);
        if (pushed) scopes.pop();
        return;
      } else {
        declarePattern(node.name, BINDING.OPAQUE, hoisted, hoisted);
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const rhsMask = bindingKindOfExpression(node.right, lookup);
      visit(node.left);
      visit(node.right);
      assignTarget(node.left, rhsMask, node.right);
      if (pushed) scopes.pop();
      return;
    }
    if (ts.isCallExpression(node)) {
      const callee = unwrapExpr(node.expression);
      let label = null;
      if (ts.isIdentifier(callee)) {
        if ((lookup(callee.text) & BINDING.CLAIM) !== 0) label = `${callee.text}()`;
      } else {
        let name = null;
        let receiver = null;
        if (ts.isPropertyAccessExpression(callee)) {
          name = callee.name.text;
          receiver = callee.expression;
        } else if (
          ts.isElementAccessExpression(callee) &&
          ts.isStringLiteral(callee.argumentExpression)
        ) {
          name = callee.argumentExpression.text;
          receiver = callee.expression;
        }
        if (
          name === "claim" &&
          receiver !== null &&
          (bindingKindOfExpression(receiver, lookup) & BINDING.RESOURCES) !== 0
        ) {
          label = `${receiver.getText()}.claim`;
        }
      }
      if (label !== null) calls.push({ node, label });
    }
    ts.forEachChild(node, visit);
    if (pushed) scopes.pop();
  };
  if (setup.body !== undefined) visit(setup.body);
  return calls;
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
  // the file is walked with its own parameter and scope chain, so an unrelated object carrying
  // a `.claim` property somewhere else in the file is not this rule's.
  const visit = (node) => {
    let setup = null;
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "setup") {
      setup = node;
    } else if (
      // A `setup = (ctx) => { ... }` class field is the same contract as the method form.
      ts.isPropertyDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "setup" &&
      node.initializer !== undefined &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      setup = node.initializer;
    }
    if (setup !== null && setup.body !== undefined) {
      for (const { node: call, label } of resourcesClaimCallsOf(setup)) {
        const { line, col } = posOf(call);
        violations.push({
          key: `no-direct-resources-claim|${rel}|${label}`,
          file: rel,
          line,
          col,
          rule: "no-direct-resources-claim",
          specifier: label,
          hint: "Do not reach into the DI context's resources.claim() directly from a plugin; declare a DI @Use() dependency or slot.",
        });
      }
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
  for (const absPath of files.filter((f) => isRuntimeSourceFile(f))) {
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

/**
 * Every edge count in a baseline must be a non-negative safe integer, wherever the baseline
 * comes from: a malformed or non-numeric count is a corrupt baseline, not a permissive zero —
 * a ratchet fed a count it cannot trust must refuse it loudly rather than compare garbage.
 * Returns the first offending message, or null when every count is one it can trust.
 */
function libraryEdgeCountError(edges) {
  for (const [edge, count] of Object.entries(edges)) {
    if (!Number.isSafeInteger(count) || count < 0) {
      return `library edge '${edge}' is not a non-negative safe integer`;
    }
  }
  return null;
}

function baselineLibraryEdges(base) {
  const edges = base?.libraryEdges;
  if (!isPlainObject(edges)) {
    return {
      error:
        "baseline carries no `libraryEdges` object — with --baseline the library audit must not be silently disabled; run --update-baseline to write one",
    };
  }
  const countError = libraryEdgeCountError(edges);
  if (countError !== null) return { error: countError };
  return { edges };
}

/**
 * The baseline file at a git ref, with the three outcomes said apart rather than collapsed:
 *   - `{ error }` — the ref names no commit this repository knows, a Git error met on the way,
 *     or the file is there but unreadable, not valid JSON, or carries malformed edge counts.
 *     An error, never a skip: a typo'd ref, a corrupt repository, or a corrupt baseline must
 *     not turn the ratchet off.
 *   - `{ missing: true }` — the ref is a real commit and `git ls-tree --name-only` answers it
 *     with an empty listing (exit 0, no output): the baseline genuinely does not exist there
 *     (a branch the baseline predates). The one bootstrap case a run may skip over. A
 *     non-zero `ls-tree` exit is a Git error and comes back as `{ error }` — swallowing it as
 *     absence would silently disable the comparison, which a mere `cat-file -e` catch would.
 *   - `{ base }` — the baseline, parsed, with every `libraryEdges` count validated.
 *
 * The file's path is resolved against the repository root, so the comparison works from any
 * working directory the script is invoked in.
 */
function baselineAtRef(ref, baselinePath) {
  const rel = path.relative(REPO_ROOT, baselinePath).split(path.sep).join("/");
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
      cwd: REPO_ROOT,
      stdio: ["ignore", "ignore", "ignore"],
    });
  } catch {
    return { error: `--base-ref '${ref}' does not name a commit known to this repository` };
  }
  let listed;
  try {
    listed = execFileSync("git", ["ls-tree", "--name-only", ref, "--", rel], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 1024 * 1024,
    });
  } catch (err) {
    return { error: `cannot look up ${rel} at '${ref}': ${err.message}` };
  }
  if (listed.trim() === "") return { missing: true };
  let raw;
  try {
    raw = execFileSync("git", ["show", `${ref}:${rel}`], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    return { error: `cannot read ${rel} at '${ref}': ${err.message}` };
  }
  let base;
  try {
    base = JSON.parse(raw);
  } catch {
    return { error: `baseline at '${ref}':${rel} is not valid JSON` };
  }
  // The ref's counts feed the ratchet: a malformed or non-numeric one is a corrupt baseline,
  // not a permissive zero, so the comparison refuses it loudly instead of trusting garbage.
  const edges = base?.libraryEdges;
  if (edges !== undefined && !isPlainObject(edges)) {
    return {
      error: `baseline at '${ref}':${rel} carries a \`libraryEdges\` that is not an object`,
    };
  }
  if (isPlainObject(edges)) {
    const countError = libraryEdgeCountError(edges);
    if (countError !== null) {
      return { error: `baseline at '${ref}':${rel} ${countError}` };
    }
  }
  return { base };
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
  // Writing the baseline is about this checkout alone; a base-ref comparison wants a ref that
  // stays put, and the two answers have nothing to say to each other.
  if (updateBaseline && baseRef !== null) {
    die("--update-baseline writes this checkout's baseline and takes no --base-ref");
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
  const scanned = files.filter((f) => isRuntimeSourceFile(f));
  // An explicit target that leaves nothing after the runtime filter is a mistake worth dying
  // on: a test spec or a declaration file alone would scan zero files and exit 0 over
  // whatever the tree carries.
  if (targets.length > 0 && scanned.length === 0) {
    die(
      `no runtime source scanned — target does not exist or holds only test/declaration files: ${targets.join(", ")}`,
    );
  }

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
    const at = baselineAtRef(baseRef, baselinePath);
    if (at.error !== undefined) die(at.error);
    if (at.missing === true) {
      // The bootstrap case: the ref predates the baseline file, so the library-edge ratchet
      // has nothing to compare. Zero plugin violations is enforced all the same — a branch
      // whose first baseline already baselined a violation must not slip through on it.
      const headViolations = Array.isArray(headBaseline.pluginViolations)
        ? headBaseline.pluginViolations
        : [];
      if (headViolations.length > 0) {
        console.log(
          `No baseline at '${baseRef}' — the library-edge comparison is skipped, but plugin violations must stay zero regardless:`,
        );
        for (const key of headViolations) {
          console.log(
            `  [base-ref-ratchet] plugin violation '${key}' is baselined in this checkout (must stay zero)`,
          );
        }
        process.exit(1);
      }
      console.log(
        `No baseline at '${baseRef}' — skipping the library-edge comparison (first run on a branch without one); plugin violations are zero.`,
      );
    } else {
      const ratchet = ratchetAgainstBaseRef(headBaseline, at.base, baseRef);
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
  isRuntimeSourceFile,
  runtimeSpecifiersOf,
  scanFile,
  specifierOfRelativeTarget,
};
