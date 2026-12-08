#!/usr/bin/env node
/**
 * Repository-wide architectural and content invariants that previously lived only in agent prose.
 *
 * Fast, zero-build check (uses the TypeScript parser from root devDependencies so comments never
 * cause false positives). Wired into `pnpm check:invariants` and CI's `style` job.
 *
 * Rules checked:
 * 1. `library/<pkg>` -> `packages/server` one-way boundary:
 *    - No `library/<pkg>` manifest declares `@prismshadow/penguin-server`.
 *    - Non-web `library/<pkg>/src/` never imports `@prismshadow/penguin-server` or `packages/server`.
 *    - `library/<pkg>/src/web/` may only use `import type` from `@prismshadow/penguin-server/api`.
 * 2. `packages/core/src` isolation:
 *    - Never imports `@prismshadow/penguin-{server,library-*,web,cli,ui}`.
 *    - Contains no non-comment vendor hostnames, concrete model IDs, or `*_API_KEY` env names
 *      (gateway hostnames in `packages/core/src/llm/app-attribution.ts` are the single exception).
 * 3. Frontend packages (`web`, `ui`, `landing`, `docs`, `ui-gallery`) depend on no styling utility
 *    library (`clsx`, `classnames`, `tailwind-merge`, `class-variance-authority`, `cva`).
 * 4. Public-site bundle isolation (`landing/src`, `docs/src`, `ui/src/components/site`):
 *    - Never imports `GlyphIcon` or `MenuItem` (which pull full theme icon sets into site bundles).
 * 5. `changelog/unreleased/` contract (enforced directly without choking on frozen `changelog/0.x`):
 *    - No `changelog/INDEX.md`.
 *    - Bilingual `YYYY-MM-DD-<slug>.md` + `.zh.md` pairs, valid metadata order and values, full
 *      URL links (no bare `#N`, ignoring 6-digit hex colors), exact counterpart link (never
 *      self-linked), `Breaking` -> Compatibility section, matching H2 count, and no forbidden
 *      reasoning headings.
 * 6. Retired RFC number: `rfcs/PRFC-0013-*` must not exist.
 * 7. Blog post images under `packages/landing/content/blog/` use repo-local `/blog-assets/...`
 *    paths, never `raw.githubusercontent.com` image URLs (footnote links remain allowed).
 * 8. Governance docs (`AGENTS.md`, `.github/*.md`, `changelog/README*.md`, `rfcs/README*.md`)
 *    never reference non-existent `.agents/...` files (prevents dead-pointer tool-call waste).
 *
 * Usage: node scripts/check-repo-invariants.mjs
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage", ".turbo"]);

const FRONTEND_PACKAGES = [
  "packages/web",
  "packages/ui",
  "packages/landing",
  "packages/docs",
  "packages/ui-gallery",
];

const BANNED_STYLE_DEPS = new Set([
  "clsx",
  "classnames",
  "tailwind-merge",
  "class-variance-authority",
  "cva",
]);

const CORE_FORBIDDEN_IMPORT_RE = /^@prismshadow\/penguin-(?:server|library-|web|cli|ui)(?:\/|$)/;

const CORE_VENDOR_HOST_RE =
  /\b(?:api\.openai\.com|api\.anthropic\.com|api\.deepseek\.com|generativelanguage\.googleapis\.com|dashscope\.aliyuncs\.com|openrouter\.ai|api\.moonshot\.[a-z]+|api\.minimax\.[a-z]+|ark\.cn-beijing\.volces\.com|api\.x\.ai|api\.groq\.com|api\.mistral\.ai)\b/i;

const CORE_MODEL_ID_RE =
  /\b(?:gpt-4o|gpt-5(?:[.-][a-z0-9]+)*|claude-(?:3|sonnet|opus|haiku)[-.0-9a-z]*|deepseek-(?:chat|reasoner)|gemini-[23]\.[0-9a-z.-]*|qwen-max|qwen3[-.0-9a-z]*|minimax-m[0-9][-.0-9a-z]*)\b/i;

const CORE_ENV_KEY_RE = /\b[A-Z][A-Z0-9]*_API_KEY\b/;

const ATTRIBUTION_ALLOWLIST = new Set(["packages/core/src/llm/app-attribution.ts"]);

const SITE_FORBIDDEN_IMPORTS = new Set(["GlyphIcon", "MenuItem"]);

const CHANGELOG_FILE_RE = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*(\.zh)?\.md$/;
const CHANGELOG_FIELD_ORDER = ["Date", "Type", "Scope", "PR", "Issue", "Breaking"];
const CHANGELOG_TYPES = new Set(["feature", "fix", "refactor", "process"]);
const CHANGELOG_FORBIDDEN_H2 = new Set([
  "why",
  "problem",
  "decision",
  "alternatives considered",
  "alternatives",
  "verification",
  "risks",
  "为什么",
  "问题",
  "决策",
  "备选方案",
  "验证",
  "风险",
]);

const toPosix = (p) => p.replaceAll("\\", "/");

function walkFiles(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

function parseSource(filePath, text) {
  const kind = filePath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : filePath.endsWith(".jsx")
      ? ts.ScriptKind.JSX
      : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, kind);
}

/** Collect every static/dynamic module import/re-export in a TS/TSX source tree. */
function collectModuleSpecs(sf) {
  const specs = [];
  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const isTypeOnly =
        Boolean(clause?.isTypeOnly) ||
        (clause !== undefined &&
          clause.name === undefined &&
          clause.namedBindings !== undefined &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.length > 0 &&
          clause.namedBindings.elements.every((el) => el.isTypeOnly));
      const names = [];
      if (clause?.name) names.push(clause.name.text);
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          names.push((el.propertyName ?? el.name).text);
        }
      }
      specs.push({
        spec: node.moduleSpecifier.text,
        isTypeOnly,
        names,
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      });
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.exportClause;
      const isTypeOnly =
        node.isTypeOnly ||
        (clause !== undefined &&
          ts.isNamedExports(clause) &&
          clause.elements.length > 0 &&
          clause.elements.every((el) => el.isTypeOnly));
      const names = [];
      if (clause && ts.isNamedExports(clause)) {
        for (const el of clause.elements) {
          names.push((el.propertyName ?? el.name).text);
        }
      }
      specs.push({
        spec: node.moduleSpecifier.text,
        isTypeOnly,
        names,
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specs.push({
        spec: node.arguments[0].text,
        isTypeOnly: false,
        names: [],
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return specs;
}

/** Rule 1: library packages never depend on or value-imports `packages/server`. */
export function checkLibraryServerBoundary(root) {
  const failures = [];
  const libDir = join(root, "library");
  if (!existsSync(libDir)) return failures;

  for (const entry of readdirSync(libDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgPath = join(libDir, entry.name, "package.json");
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
        if (pkg[section]?.["@prismshadow/penguin-server"] !== undefined) {
          failures.push(
            `library/${entry.name}/package.json: ${section} must not reference @prismshadow/penguin-server`,
          );
        }
      }
    }
    const srcDir = join(libDir, entry.name, "src");
    for (const file of walkFiles(srcDir, [".ts", ".tsx", ".mts", ".js", ".mjs"])) {
      const rel = toPosix(relative(root, file));
      if (rel.includes("/test/") || rel.endsWith(".d.ts")) continue;
      const isWeb = rel.includes("/src/web/");
      const sf = parseSource(file, readFileSync(file, "utf8"));
      for (const item of collectModuleSpecs(sf)) {
        const targetsServer =
          item.spec === "@prismshadow/penguin-server" ||
          item.spec.startsWith("@prismshadow/penguin-server/") ||
          /(?:^|\/)packages\/server(?:\/|$)/.test(item.spec);
        if (!targetsServer) continue;
        if (!isWeb) {
          failures.push(
            `${rel}:${item.line}: library package must not import server (${item.spec})`,
          );
        } else if (!item.isTypeOnly || item.spec !== "@prismshadow/penguin-server/api") {
          failures.push(
            `${rel}:${item.line}: library web half may only \`import type\` from @prismshadow/penguin-server/api (got ${item.isTypeOnly ? "type" : "value"} import from ${item.spec})`,
          );
        }
      }
    }
  }
  return failures;
}

/** Rule 2: `packages/core/src` has no host/library imports and no hardcoded vendor/model/env literals. */
export function checkCoreIsolation(root) {
  const failures = [];
  const coreSrc = join(root, "packages", "core", "src");
  for (const file of walkFiles(coreSrc, [".ts", ".tsx", ".mts"])) {
    if (file.endsWith(".d.ts")) continue;
    const rel = toPosix(relative(root, file));
    const sf = parseSource(file, readFileSync(file, "utf8"));
    for (const item of collectModuleSpecs(sf)) {
      if (CORE_FORBIDDEN_IMPORT_RE.test(item.spec)) {
        failures.push(`${rel}:${item.line}: core must not import ${item.spec}`);
      }
    }
    const allowGatewayHost = ATTRIBUTION_ALLOWLIST.has(rel);
    function visitLiterals(node) {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        const text = node.text;
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (!allowGatewayHost) {
          const host = text.match(CORE_VENDOR_HOST_RE);
          if (host) {
            failures.push(
              `${rel}:${line}: core must not hardcode vendor hostname "${host[0]}" (move to library/model or MMSP)`,
            );
          }
        }
        const model = text.match(CORE_MODEL_ID_RE);
        if (model) {
          failures.push(
            `${rel}:${line}: core must not hardcode model id "${model[0]}" (move to library/model catalog)`,
          );
        }
        const envKey = text.match(CORE_ENV_KEY_RE);
        if (envKey) {
          failures.push(
            `${rel}:${line}: core must not hardcode vendor env key "${envKey[0]}" (MMSP owns credential lookup)`,
          );
        }
      }
      ts.forEachChild(node, visitLiterals);
    }
    visitLiterals(sf);
  }
  return failures;
}

/** Rule 3: Frontend packages stay free of class-merging / variant utility libraries. */
export function checkBannedStyleDeps(root) {
  const failures = [];
  for (const pkgRel of FRONTEND_PACKAGES) {
    const pkgPath = join(root, pkgRel, "package.json");
    if (!existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    for (const section of ["dependencies", "devDependencies"]) {
      for (const dep of Object.keys(pkg[section] ?? {})) {
        if (BANNED_STYLE_DEPS.has(dep)) {
          failures.push(`${pkgRel}/package.json: banned styling dependency "${dep}" in ${section}`);
        }
      }
    }
  }
  return failures;
}

/** Rule 4: Public sites and shared site components must not pull theme icon sets (`GlyphIcon`/`MenuItem`). */
export function checkSiteBundleIsolation(root) {
  const failures = [];
  const dirs = [
    join(root, "packages", "landing", "src"),
    join(root, "packages", "docs", "src"),
    join(root, "packages", "ui", "src", "components", "site"),
  ];
  for (const dir of dirs) {
    for (const file of walkFiles(dir, [".ts", ".tsx"])) {
      const rel = toPosix(relative(root, file));
      const sf = parseSource(file, readFileSync(file, "utf8"));
      for (const item of collectModuleSpecs(sf)) {
        for (const name of item.names) {
          if (SITE_FORBIDDEN_IMPORTS.has(name)) {
            failures.push(
              `${rel}:${item.line}: public-site source must not import ${name} (use site-icons / MenuRow)`,
            );
          }
        }
      }
    }
  }
  return failures;
}

function parseChangelogEntry(text) {
  const lines = text.split(/\r?\n/);
  const fields = [];
  const h2s = [];
  let inFence = false;
  const bareRefs = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const fieldMatch = line.match(/^-\s+\*\*([A-Za-z]+):\*\*\s*(.*)$/);
    if (fieldMatch && h2s.length === 0) {
      fields.push({ name: fieldMatch[1], value: fieldMatch[2].trim(), line: i + 1 });
    }
    const h2Match = line.match(/^##\s+(.+?)\s*$/);
    if (h2Match) {
      h2s.push({ title: h2Match[1].trim(), line: i + 1 });
    }
    // Strip inline code and markdown links before checking for bare `#123` references.
    const scrubbed = line
      .replace(/`[^`]*`/g, " ")
      .replace(/\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/https?:\/\/\S+/g, " ");
    for (const m of scrubbed.matchAll(/(?:^|[\s(（【,:;])#(\d{1,5})(?![0-9a-fA-F])/g)) {
      bareRefs.push({ ref: `#${m[1]}`, line: i + 1 });
    }
  }
  return { fields, h2s, bareRefs };
}

/** Rule 5: `changelog/unreleased/` pair, naming, metadata order, links, and forbidden H2s. */
export function checkChangelogUnreleased(root) {
  const failures = [];
  const clDir = join(root, "changelog");
  if (!existsSync(clDir)) return failures;

  for (const entry of readdirSync(clDir)) {
    if (entry.toLowerCase() === "index.md") {
      failures.push(
        `changelog/${entry}: changelog index files are forbidden (zero-conflict layout)`,
      );
    }
  }

  const unreleased = join(clDir, "unreleased");
  if (!existsSync(unreleased)) return failures;

  const files = readdirSync(unreleased).filter((f) => f !== ".gitkeep");
  const fileSet = new Set(files);
  const parsedByBase = new Map();

  for (const name of files.sort()) {
    const rel = `changelog/unreleased/${name}`;
    const match = name.match(CHANGELOG_FILE_RE);
    if (!match) {
      failures.push(
        `${rel}: filename must match YYYY-MM-DD-slug.md (or .zh.md) in lowercase kebab-case`,
      );
      continue;
    }
    const dateFromName = match[1];
    const isZh = Boolean(match[2]);
    const base = isZh ? name.slice(0, -".zh.md".length) : name.slice(0, -".md".length);
    const counterpart = isZh ? `${base}.md` : `${base}.zh.md`;
    if (!fileSet.has(counterpart)) {
      failures.push(`${rel}: missing bilingual counterpart changelog/unreleased/${counterpart}`);
    }

    const rawText = readFileSync(join(unreleased, name), "utf8");
    const parsed = parseChangelogEntry(rawText);
    let entryPair = parsedByBase.get(base);
    if (!entryPair) {
      entryPair = {};
      parsedByBase.set(base, entryPair);
    }
    entryPair[isZh ? "zh" : "en"] = { name, ...parsed };

    // Counterpart link check (catches self-links like `[English](...zh.md)` and missing pairs).
    if (fileSet.has(counterpart)) {
      const mdLinks = [...rawText.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map((m) => m[1].trim());
      if (mdLinks.some((href) => href === name || href === `./${name}`)) {
        failures.push(
          `${rel}: counterpart link points to itself (${name}); link to ${counterpart} instead`,
        );
      }
      if (!mdLinks.some((href) => href === counterpart || href === `./${counterpart}`)) {
        failures.push(`${rel}: missing markdown link to bilingual counterpart (${counterpart})`);
      }
    }

    // Validate field names, order, and values.
    let lastOrder = -1;
    const seen = new Map();
    for (const f of parsed.fields) {
      const idx = CHANGELOG_FIELD_ORDER.indexOf(f.name);
      if (idx === -1) {
        failures.push(`${rel}:${f.line}: unknown metadata field "${f.name}"`);
        continue;
      }
      if (idx <= lastOrder) {
        failures.push(
          `${rel}:${f.line}: metadata field "${f.name}" is out of order (expected ${CHANGELOG_FIELD_ORDER.join(" / ")})`,
        );
      }
      lastOrder = idx;
      seen.set(f.name, f.value);
    }

    for (const req of ["Date", "Type", "Scope"]) {
      if (!seen.has(req)) failures.push(`${rel}: missing required metadata field **${req}:**`);
    }
    if (seen.has("Date") && seen.get("Date") !== dateFromName) {
      failures.push(
        `${rel}: **Date:** "${seen.get("Date")}" does not match filename date ${dateFromName}`,
      );
    }
    if (seen.has("Type") && !CHANGELOG_TYPES.has(seen.get("Type"))) {
      failures.push(
        `${rel}: **Type:** "${seen.get("Type")}" must be one of ${[...CHANGELOG_TYPES].join(", ")}`,
      );
    }
    if (seen.has("Scope") && !/`[^`]+`/.test(seen.get("Scope"))) {
      failures.push(`${rel}: **Scope:** must use backticked scope names (e.g. \`core\`, \`web\`)`);
    }
    for (const linkField of ["PR", "Issue"]) {
      const val = seen.get(linkField);
      if (val !== undefined && !/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(val)) {
        failures.push(
          `${rel}: **${linkField}:** must contain a full markdown URL link (omit if inapplicable)`,
        );
      }
    }
    for (const h of parsed.h2s) {
      if (CHANGELOG_FORBIDDEN_H2.has(h.title.toLowerCase())) {
        failures.push(
          `${rel}:${h.line}: forbidden reasoning heading "## ${h.title}" (reasoning belongs in the PR body)`,
        );
      }
    }
    if (seen.has("Breaking")) {
      const want = isZh ? "兼容性" : "compatibility";
      if (!parsed.h2s.some((h) => h.title.toLowerCase() === want)) {
        failures.push(
          `${rel}: **Breaking:** entry must include a "## ${isZh ? "兼容性" : "Compatibility"}" section`,
        );
      }
    }
    for (const b of parsed.bareRefs) {
      failures.push(`${rel}:${b.line}: bare reference ${b.ref} must be a full markdown URL link`);
    }
  }

  for (const [base, pair] of parsedByBase) {
    if (!pair.en || !pair.zh) continue;
    const enMap = new Map(pair.en.fields.map((f) => [f.name, f.value]));
    const zhMap = new Map(pair.zh.fields.map((f) => [f.name, f.value]));
    for (const key of ["Date", "Type", "Scope"]) {
      if (enMap.get(key) !== zhMap.get(key)) {
        failures.push(
          `changelog/unreleased/${base}: **${key}:** differs between .md (${enMap.get(key)}) and .zh.md (${zhMap.get(key)})`,
        );
      }
    }
    if (enMap.has("Breaking") !== zhMap.has("Breaking")) {
      failures.push(
        `changelog/unreleased/${base}: **Breaking:** presence differs between .md and .zh.md`,
      );
    }
    if (pair.en.h2s.length !== pair.zh.h2s.length) {
      failures.push(
        `changelog/unreleased/${base}: H2 section count differs (.md has ${pair.en.h2s.length}, .zh.md has ${pair.zh.h2s.length})`,
      );
    }
  }

  return failures;
}

/** Rule 6: RFC number 0013 is permanently retired (HMR moved to PRFC-0002). */
export function checkRetiredRfcs(root) {
  const failures = [];
  const rfcsDir = join(root, "rfcs");
  if (!existsSync(rfcsDir)) return failures;
  for (const name of readdirSync(rfcsDir)) {
    if (/^PRFC-0013\b/i.test(name)) {
      failures.push(`rfcs/${name}: PRFC-0013 is retired (HMR landed as PRFC-0002)`);
    }
  }
  return failures;
}

/** Rule 7: Blog post images reference `/blog-assets/...`, never `raw.githubusercontent.com`. */
export function checkBlogAssetUrls(root) {
  const failures = [];
  const blogDir = join(root, "packages", "landing", "content", "blog");
  for (const file of walkFiles(blogDir, [".md", ".mdx"])) {
    const rel = toPosix(relative(root, file));
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (
        /!\[[^\]]*\]\(\s*https?:\/\/raw\.githubusercontent\.com\//i.test(line) ||
        /<img\b[^>]*\bsrc\s*=\s*["']https?:\/\/raw\.githubusercontent\.com\//i.test(line)
      ) {
        failures.push(
          `${rel}:${idx + 1}: blog image must use repo-local /blog-assets/... instead of raw.githubusercontent.com`,
        );
      }
    });
  }
  return failures;
}

/** Rule 8: Governance docs never cite non-existent local `.agents/...` files. */
export function checkDocPointers(root) {
  const failures = [];
  const docFiles = [
    join(root, "AGENTS.md"),
    join(root, "changelog", "README.md"),
    join(root, "changelog", "README.zh.md"),
    join(root, "rfcs", "README.md"),
    join(root, "rfcs", "README.zh.md"),
    ...walkFiles(join(root, ".github"), [".md"]),
  ].filter((p) => existsSync(p));

  const agentRefRe = /(?<![A-Za-z0-9_/:])(?:\.\.\/)*(\.agents\/[A-Za-z0-9._/-]+\.(?:md|sh|mjs))/g;
  for (const file of docFiles) {
    const rel = toPosix(relative(root, file));
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      const scrubbed = line.replace(/https?:\/\/\S+/g, " ");
      for (const m of scrubbed.matchAll(agentRefRe)) {
        const target = m[1];
        if (!existsSync(join(root, target))) {
          failures.push(`${rel}:${idx + 1}: dead pointer to non-existent "${target}"`);
        }
      }
    });
  }
  return failures;
}

export function checkAllInvariants(root) {
  return [
    ...checkLibraryServerBoundary(root),
    ...checkCoreIsolation(root),
    ...checkBannedStyleDeps(root),
    ...checkSiteBundleIsolation(root),
    ...checkChangelogUnreleased(root),
    ...checkRetiredRfcs(root),
    ...checkBlogAssetUrls(root),
    ...checkDocPointers(root),
  ];
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const root = join(import.meta.dirname, "..");
  const failures = checkAllInvariants(root);
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`);
    process.exit(1);
  }
  console.log("ok   repo architectural and content invariants clean");
}
