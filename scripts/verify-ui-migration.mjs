#!/usr/bin/env node
/**
 * Full-stack AST verification that the Desktop & Web UI has been 100% migrated onto
 * `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`.
 *
 * Scans every client/shell source tree shipped in the Desktop & Web App:
 *   - packages/desktop/src
 *   - packages/web/src
 *   - library/<domain>/src/web
 *   - plugins/<plugin>/src/web
 *   - packages/ui/src/components (excluding the 8 foundational definition files that the
 *     compound primitives wrap or keep for backwards-compatible root exports)
 *
 * Checks enforced via the TypeScript compiler AST:
 *   1. Zero legacy JSX tags (`<Modal>`, `<ConfirmModal>`, `<Dropdown>`, `<Menu>`, `<MenuItem>`,
 *      `<MenuRadioItem>`, `<MenuSeparator>`, `<MenuLabel>`, `<Notice>`, `<NoticeStrip>`,
 *      `<FieldLabel>`, `<GlyphIcon>`, `<CardHeader title=...>` / `<CardHeader {...x}>`,
 *      `<Tabs items=...>` / `<Tabs {...x}>`), resolved through actual import bindings and
 *      namespace property accesses so local identifiers are never false positives and aliased
 *      imports (`import { Modal as M }`, `<UI.Modal>`) cannot slip past.
 *   2. Zero primitive, legacy overlay/notice/icon symbols, or namespace imports (`import * as UI`)
 *      from root `@prismshadow/penguin-ui` across `packages/desktop/src`, `packages/web/src`,
 *      `library/<domain>/src/web`, and `plugins/<plugin>/src/web`.
 *   3. Zero `d={ICONS.*}` or `d={ICONS["*"]}` JSX icon attributes (including aliased `ICONS`
 *      bindings and `UI.ICONS.*` namespace accesses) outside the foundational definitions.
 *   4. Optional `--check-desktop-build`: verifies `packages/web/dist/index.html`,
 *      `packages/desktop/dist/main.js`, `packages/desktop/dist/preload.cjs`, and
 *      `packages/desktop/dist/server.js` exist and `packages/desktop/scripts/preflight.mjs` passes.
 *
 * Usage:
 *   node scripts/verify-ui-migration.mjs [--check-desktop-build]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireFromUi = createRequire(path.join(ROOT, "packages/ui/package.json"));
const ts = requireFromUi("typescript");

/**
 * The 8 foundational definition files in `packages/ui/src/components` that define the underlying
 * renderers wrapped by `packages/ui/src/primitives/*` or kept for root backwards compatibility.
 */
export const UI_FOUNDATION_FILES = new Set([
  "packages/ui/src/components/overlays/modal/modal.tsx",
  "packages/ui/src/components/overlays/confirm-modal/confirm-modal.tsx",
  "packages/ui/src/components/overlays/dropdown/dropdown.tsx",
  "packages/ui/src/components/overlays/menu/menu.tsx",
  "packages/ui/src/components/feedback/notice/notice.tsx",
  "packages/ui/src/components/feedback/notice/notice-strip.tsx",
  "packages/ui/src/components/forms/field/field.tsx",
  "packages/ui/src/components/icons/glyph-icon/glyph-icon.tsx",
]);

export const LEGACY_JSX_TAGS = new Set([
  "Modal",
  "ConfirmModal",
  "Dropdown",
  "Menu",
  "MenuItem",
  "MenuRadioItem",
  "MenuSeparator",
  "MenuLabel",
  "Notice",
  "NoticeStrip",
  "FieldLabel",
  "GlyphIcon",
]);

export const FORBIDDEN_ROOT_LEGACY_IMPORTS = new Set([
  ...LEGACY_JSX_TAGS,
  "ModalProps",
  "ConfirmModalProps",
  "DropdownProps",
  "MenuProps",
  "MenuItemProps",
  "MenuRadioItemProps",
  "NoticeProps",
  "NoticeStripTone",
  "GlyphIconProps",
]);

const UI_PACKAGE_SPECS = new Set([
  "@prismshadow/penguin-ui",
  "@prismshadow/penguin-ui/primitives",
  "@prismshadow/penguin-ui/icons",
]);

const UI_CANONICAL_MODULE_STEMS = new Set([
  "packages/ui/src/index",
  "packages/ui/src/primitives/index",
  "packages/ui/src/primitives/dialog",
  "packages/ui/src/primitives/alert-dialog",
  "packages/ui/src/primitives/dropdown-menu",
  "packages/ui/src/primitives/alert",
  "packages/ui/src/primitives/label",
  "packages/ui/src/primitives/separator",
  "packages/ui/src/primitives/lucide-icons",
  "packages/ui/src/components/icons/icons",
  "packages/ui/src/components/layout/card/card",
  "packages/ui/src/components/navigation/tabs/tabs",
  ...[...UI_FOUNDATION_FILES].map((f) => f.replace(/\.tsx?$/, "")),
]);

function isUiRelevantSpecifier(rel, spec, checkImports) {
  if (UI_PACKAGE_SPECS.has(spec)) return true;
  if (!checkImports && (spec.startsWith("./") || spec.startsWith("../"))) {
    const fromDir = path.posix.dirname(rel.replaceAll("\\", "/"));
    const resolved = path.posix
      .normalize(path.posix.join(fromDir, spec))
      .replace(/\.(?:[cm]?[jt]sx?)$/, "");
    return (
      UI_CANONICAL_MODULE_STEMS.has(resolved) || UI_CANONICAL_MODULE_STEMS.has(`${resolved}/index`)
    );
  }
  return false;
}

let cachedPrimitivesExports = null;
export function getPrimitivesExportSet() {
  if (cachedPrimitivesExports !== null) return cachedPrimitivesExports;
  const primEntry = path.join(ROOT, "packages/ui/src/primitives/index.ts");
  const program = ts.createProgram([primEntry], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
  });
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(primEntry);
  const modSymbol = checker.getSymbolAtLocation(sourceFile);
  cachedPrimitivesExports = new Set(checker.getExportsOfModule(modSymbol).map((s) => s.getName()));
  return cachedPrimitivesExports;
}

function exprReferencesIcons(expr, iconsBindings, uiNamespaces) {
  let hit = false;
  const walk = (node) => {
    if (hit) return;
    if (ts.isIdentifier(node) && iconsBindings.has(node.text)) {
      // Skip property/method name position on unrelated objects (`foo.ICONS` when `foo` is not a UI namespace).
      const p = node.parent;
      const isNonTargetPropName =
        (ts.isPropertyAccessExpression(p) && p.name === node) ||
        (ts.isPropertyAssignment(p) && p.name === node);
      if (!isNonTargetPropName) {
        hit = true;
        return;
      }
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      uiNamespaces.has(node.expression.text) &&
      node.name.text === "ICONS"
    ) {
      hit = true;
      return;
    }
    if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      uiNamespaces.has(node.expression.text) &&
      node.argumentExpression &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === "ICONS"
    ) {
      hit = true;
      return;
    }
    ts.forEachChild(node, walk);
  };
  walk(expr);
  return hit;
}

/**
 * Audits a single TypeScript / TSX file's AST for UI migration violations.
 */
export function auditSourceText({
  rel,
  text,
  checkImports = true,
  primitivesExports = getPrimitivesExportSet(),
}) {
  const isTsx = rel.endsWith(".tsx");
  const sf = ts.createSourceFile(
    rel,
    text,
    ts.ScriptTarget.Latest,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const legacyTagViolations = [];
  const leakedImportViolations = [];
  const inlineIconsViolations = [];
  let primitivesImportCount = 0;
  let iconsImportCount = 0;
  const compoundCounts = {
    Dialog: 0,
    AlertDialog: 0,
    DropdownMenu: 0,
    Alert: 0,
    AlertStrip: 0,
    CardCompound: 0,
    TabsCompound: 0,
    Label: 0,
    Separator: 0,
  };

  /** localName -> canonical UI symbol name (imported from @prismshadow/penguin-ui* or relative ui module) */
  const uiBindings = new Map();
  /** localName -> moduleSpecifier for `import * as NS` from @prismshadow/penguin-ui* or relative ui module */
  const uiNamespaces = new Map();
  /** local identifiers bound to the `ICONS` registry */
  const iconsBindings = new Set();

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const spec = stmt.moduleSpecifier.text;
    if (spec === "@prismshadow/penguin-ui/primitives") primitivesImportCount++;
    if (spec === "@prismshadow/penguin-ui/icons") iconsImportCount++;

    const clause = stmt.importClause;
    if (!clause) continue;

    if (checkImports && spec === "@prismshadow/penguin-ui") {
      if (clause.name) {
        leakedImportViolations.push(
          `${rel}:${lineOf(clause.name)} default-imports "${clause.name.text}" from "@prismshadow/penguin-ui"`,
        );
      }
      if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        leakedImportViolations.push(
          `${rel}:${lineOf(clause.namedBindings)} namespace-imports "* as ${clause.namedBindings.name.text}" from "@prismshadow/penguin-ui"`,
        );
      }
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          const imported = (el.propertyName ?? el.name).text;
          if (primitivesExports.has(imported) || FORBIDDEN_ROOT_LEGACY_IMPORTS.has(imported)) {
            leakedImportViolations.push(
              `${rel}:${lineOf(el)} imports "${imported}" from "@prismshadow/penguin-ui" instead of "@prismshadow/penguin-ui/primitives"`,
            );
          }
        }
      }
    }

    if (checkImports && spec === "@prismshadow/penguin-ui/primitives") {
      if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        leakedImportViolations.push(
          `${rel}:${lineOf(clause.namedBindings)} namespace-imports "* as ${clause.namedBindings.name.text}" from "${spec}" (use named imports)`,
        );
      }
    }

    if (isUiRelevantSpecifier(rel, spec, checkImports)) {
      if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
        uiNamespaces.set(clause.namedBindings.name.text, spec);
      } else if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          const imported = (el.propertyName ?? el.name).text;
          const local = el.name.text;
          uiBindings.set(local, imported);
          if (imported === "ICONS") iconsBindings.add(local);
        }
      }
    }
  }

  // Within packages/ui/src/components (`checkImports === false`), a component like `card.tsx` or
  // `tabs.tsx` defines `CardHeader` / `Tabs` locally in the same file; track top-level UI symbols
  // only when they match `CardHeader` or `Tabs` inside `packages/ui/src/components`.
  if (!checkImports) {
    for (const stmt of sf.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        const name = stmt.name.text;
        if (name === "CardHeader" || name === "Tabs") {
          uiBindings.set(name, name);
        }
      }
    }
  }

  if (!isTsx) {
    return {
      legacyTagViolations,
      leakedImportViolations,
      inlineIconsViolations,
      primitivesImportCount,
      iconsImportCount,
      compoundCounts,
    };
  }

  const resolveUiTagName = (tagNameNode) => {
    if (ts.isIdentifier(tagNameNode)) {
      return uiBindings.get(tagNameNode.text) ?? null;
    }
    if (
      ts.isPropertyAccessExpression(tagNameNode) &&
      ts.isIdentifier(tagNameNode.expression) &&
      uiNamespaces.has(tagNameNode.expression.text)
    ) {
      return tagNameNode.name.text;
    }
    return null;
  };

  const visit = (node) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const rawTag = opening.tagName.getText(sf);
      const canonicalTag = resolveUiTagName(opening.tagName);

      if (canonicalTag !== null && LEGACY_JSX_TAGS.has(canonicalTag)) {
        legacyTagViolations.push(
          `${rel}:${lineOf(opening)} renders legacy <${rawTag}> (${canonicalTag})`,
        );
      }

      if (canonicalTag === "CardHeader") {
        const hasTitleAttr = opening.attributes.properties.some(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "title",
        );
        const hasSpreadAttr = opening.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p));
        if (hasTitleAttr) {
          legacyTagViolations.push(
            `${rel}:${lineOf(opening)} renders legacy <${rawTag} title=...>`,
          );
        } else if (hasSpreadAttr) {
          legacyTagViolations.push(
            `${rel}:${lineOf(opening)} spreads props onto <${rawTag} {...}> (pass explicit compound slots)`,
          );
        }
      }

      if (canonicalTag === "Tabs") {
        const hasItemsAttr = opening.attributes.properties.some(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "items",
        );
        const hasSpreadAttr = opening.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p));
        if (hasItemsAttr) {
          legacyTagViolations.push(
            `${rel}:${lineOf(opening)} renders legacy <${rawTag} items=...>`,
          );
        } else if (hasSpreadAttr) {
          legacyTagViolations.push(
            `${rel}:${lineOf(opening)} spreads props onto <${rawTag} {...}> (pass explicit value/onValueChange)`,
          );
        }
      }

      // Count migrated compound usages
      if (canonicalTag === "Dialog") compoundCounts.Dialog++;
      else if (canonicalTag === "AlertDialog") compoundCounts.AlertDialog++;
      else if (canonicalTag === "DropdownMenu" || canonicalTag === "DropdownMenuList")
        compoundCounts.DropdownMenu++;
      else if (canonicalTag === "Alert") compoundCounts.Alert++;
      else if (canonicalTag === "AlertStrip") compoundCounts.AlertStrip++;
      else if (
        canonicalTag === "CardTitle" ||
        canonicalTag === "CardAction" ||
        canonicalTag === "CardContent"
      )
        compoundCounts.CardCompound++;
      else if (canonicalTag === "TabsList") compoundCounts.TabsCompound++;
      else if (canonicalTag === "Label") compoundCounts.Label++;
      else if (canonicalTag === "Separator") compoundCounts.Separator++;

      if (iconsBindings.size > 0 || uiNamespaces.size > 0) {
        const isIconRenderer = canonicalTag === "GlyphIcon" || canonicalTag === "IconGlyph";
        const checkAllTags = checkImports || isIconRenderer;
        if (checkAllTags) {
          for (const prop of opening.attributes.properties) {
            if (ts.isJsxSpreadAttribute(prop)) {
              let spreadHit = isIconRenderer
                ? exprReferencesIcons(prop.expression, iconsBindings, uiNamespaces)
                : false;
              if (!spreadHit) {
                const walkSpread = (inner) => {
                  if (spreadHit) return;
                  if (ts.isPropertyAssignment(inner)) {
                    const propName = ts.isIdentifier(inner.name)
                      ? inner.name.text
                      : ts.isStringLiteralLike(inner.name)
                        ? inner.name.text
                        : null;
                    if (
                      propName === "d" &&
                      exprReferencesIcons(inner.initializer, iconsBindings, uiNamespaces)
                    ) {
                      spreadHit = true;
                      return;
                    }
                  }
                  ts.forEachChild(inner, walkSpread);
                };
                walkSpread(prop.expression);
              }
              if (spreadHit) {
                inlineIconsViolations.push(
                  `${rel}:${lineOf(prop)} passes inline ICONS reference (${prop.getText(sf)}) on <${rawTag}>`,
                );
              }
              continue;
            }
            if (
              ts.isJsxAttribute(prop) &&
              (isIconRenderer || prop.name.getText(sf) === "d") &&
              prop.initializer &&
              ts.isJsxExpression(prop.initializer) &&
              prop.initializer.expression &&
              exprReferencesIcons(prop.initializer.expression, iconsBindings, uiNamespaces)
            ) {
              inlineIconsViolations.push(
                `${rel}:${lineOf(prop)} passes inline ICONS reference (${prop.initializer.getText(sf)}) on <${rawTag}>`,
              );
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  return {
    legacyTagViolations,
    leakedImportViolations,
    inlineIconsViolations,
    primitivesImportCount,
    iconsImportCount,
    compoundCounts,
  };
}

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".git", ".build", "test"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.test\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function collectRoots() {
  return [
    {
      label: "packages/desktop/src",
      files: walkSourceFiles(path.join(ROOT, "packages/desktop/src")),
      checkImports: true,
    },
    {
      label: "packages/web/src",
      files: walkSourceFiles(path.join(ROOT, "packages/web/src")),
      checkImports: true,
    },
    {
      label: "library/*/src/web",
      files: fs
        .readdirSync(path.join(ROOT, "library"), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .flatMap((d) => walkSourceFiles(path.join(ROOT, "library", d.name, "src/web"))),
      checkImports: true,
    },
    {
      label: "plugins/*/src/web",
      files: fs
        .readdirSync(path.join(ROOT, "plugins"), { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .flatMap((d) => walkSourceFiles(path.join(ROOT, "plugins", d.name, "src/web"))),
      checkImports: true,
    },
    {
      label: "packages/ui/src/components",
      files: walkSourceFiles(path.join(ROOT, "packages/ui/src/components")).filter(
        (f) => !UI_FOUNDATION_FILES.has(path.relative(ROOT, f).split(path.sep).join("/")),
      ),
      checkImports: false,
    },
  ];
}

function runCli() {
  const checkDesktopBuild = process.argv.includes("--check-desktop-build");
  const primitivesExports = getPrimitivesExportSet();
  const groups = collectRoots();

  const legacyTagViolations = [];
  const leakedImportViolations = [];
  const inlineIconsViolations = [];

  let primitivesImportCount = 0;
  let iconsImportCount = 0;
  const compoundCounts = {
    Dialog: 0,
    AlertDialog: 0,
    DropdownMenu: 0,
    Alert: 0,
    AlertStrip: 0,
    CardCompound: 0,
    TabsCompound: 0,
    Label: 0,
    Separator: 0,
  };

  for (const group of groups) {
    for (const absPath of group.files) {
      const rel = path.relative(ROOT, absPath).split(path.sep).join("/");
      const text = fs.readFileSync(absPath, "utf8");
      const res = auditSourceText({
        rel,
        text,
        checkImports: group.checkImports,
        primitivesExports,
      });
      legacyTagViolations.push(...res.legacyTagViolations);
      leakedImportViolations.push(...res.leakedImportViolations);
      inlineIconsViolations.push(...res.inlineIconsViolations);
      primitivesImportCount += res.primitivesImportCount;
      iconsImportCount += res.iconsImportCount;
      for (const k of Object.keys(compoundCounts)) {
        compoundCounts[k] += res.compoundCounts[k];
      }
    }
  }

  const buildViolations = [];
  if (checkDesktopBuild) {
    try {
      execFileSync(process.execPath, [path.join(ROOT, "packages/desktop/scripts/preflight.mjs")], {
        cwd: path.join(ROOT, "packages/desktop"),
        stdio: "pipe",
      });
    } catch (err) {
      const stderr =
        err && typeof err === "object" && "stderr" in err ? String(err.stderr) : String(err);
      buildViolations.push(`Desktop preflight failed: ${stderr.trim()}`);
    }
  }

  console.log("=== PenguinHarness Desktop & Web UI Migration Audit ===");
  for (const g of groups) {
    console.log(
      `  Scanned ${g.label.padEnd(28)} ${String(g.files.length).padStart(4)} source files`,
    );
  }
  console.log("-------------------------------------------------------");
  console.log(`  @prismshadow/penguin-ui/primitives imports : ${primitivesImportCount}`);
  console.log(`  @prismshadow/penguin-ui/icons imports      : ${iconsImportCount}`);
  console.log(
    `  Compound JSX usage                         : Dialog(${compoundCounts.Dialog}), AlertDialog(${compoundCounts.AlertDialog}), DropdownMenu(${compoundCounts.DropdownMenu}), Alert(${compoundCounts.Alert}), AlertStrip(${compoundCounts.AlertStrip}), Card*(${compoundCounts.CardCompound}), TabsList(${compoundCounts.TabsCompound}), Label(${compoundCounts.Label}), Separator(${compoundCounts.Separator})`,
  );
  console.log("-------------------------------------------------------");

  const checks = [
    [
      "1. Legacy JSX tags (<Modal>, <ConfirmModal>, <Dropdown>, <Menu*>, <Notice*>, <FieldLabel>, <GlyphIcon>, prop CardHeader/Tabs)",
      legacyTagViolations,
    ],
    [
      "2. Leaked root @prismshadow/penguin-ui primitive imports in desktop/web/library/plugins",
      leakedImportViolations,
    ],
    ["3. Inline d={ICONS.*} JSX icon props", inlineIconsViolations],
    ...(checkDesktopBuild ? [["4. Desktop shell & Web dist preflight", buildViolations]] : []),
  ];

  let totalFailures = 0;
  for (const [label, list] of checks) {
    console.log(`${list.length === 0 ? "PASS" : "FAIL"}  ${label} (${list.length} violation(s))`);
    for (const item of list.slice(0, 30)) {
      console.log(`        - ${item}`);
    }
    if (list.length > 30) {
      console.log(`        ... and ${list.length - 30} more`);
    }
    totalFailures += list.length;
  }

  if (totalFailures > 0) {
    console.error(`\nverify-ui-migration: FAILED with ${totalFailures} violation(s).`);
    process.exit(1);
  }
  console.log("\nverify-ui-migration: 100% MIGRATED (0 violations).");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli();
}
