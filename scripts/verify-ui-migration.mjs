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
 *      `<FieldLabel>`, `<GlyphIcon>`, `<CardHeader title=...>`, `<Tabs items=...>`).
 *   2. Zero primitive or legacy overlay/notice/icon symbols imported from root
 *      `@prismshadow/penguin-ui` instead of `@prismshadow/penguin-ui/primitives` or `/icons`
 *      across `packages/desktop/src`, `packages/web/src`, `library/<domain>/src/web`, and
 *      `plugins/<plugin>/src/web`.
 *   3. Zero `d={ICONS.*}` JSX icon attributes outside the foundational icon/compat definitions.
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
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireFromUi = createRequire(path.join(ROOT, "packages/ui/package.json"));
const ts = requireFromUi("typescript");

const checkDesktopBuild = process.argv.includes("--check-desktop-build");

/**
 * The 8 foundational definition files in `packages/ui/src/components` that define the underlying
 * renderers wrapped by `packages/ui/src/primitives/*` or kept for root backwards compatibility.
 */
const UI_FOUNDATION_FILES = new Set([
  "packages/ui/src/components/overlays/modal/modal.tsx",
  "packages/ui/src/components/overlays/confirm-modal/confirm-modal.tsx",
  "packages/ui/src/components/overlays/dropdown/dropdown.tsx",
  "packages/ui/src/components/overlays/menu/menu.tsx",
  "packages/ui/src/components/feedback/notice/notice.tsx",
  "packages/ui/src/components/feedback/notice/notice-strip.tsx",
  "packages/ui/src/components/forms/field/field.tsx",
  "packages/ui/src/components/icons/glyph-icon/glyph-icon.tsx",
]);

const LEGACY_JSX_TAGS = new Set([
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

const FORBIDDEN_ROOT_LEGACY_IMPORTS = new Set([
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
  const groups = [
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
  return groups;
}

function getPrimitivesExportSet() {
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
  return new Set(checker.getExportsOfModule(modSymbol).map((s) => s.getName()));
}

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
    const sf = ts.createSourceFile(
      absPath,
      text,
      ts.ScriptTarget.Latest,
      true,
      absPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

    for (const stmt of sf.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      const spec = stmt.moduleSpecifier.text;
      if (spec === "@prismshadow/penguin-ui/primitives") primitivesImportCount++;
      if (spec === "@prismshadow/penguin-ui/icons") iconsImportCount++;

      if (group.checkImports && spec === "@prismshadow/penguin-ui") {
        const named = stmt.importClause?.namedBindings;
        if (named && ts.isNamedImports(named)) {
          for (const el of named.elements) {
            const imported = (el.propertyName ?? el.name).text;
            if (primitivesExports.has(imported) || FORBIDDEN_ROOT_LEGACY_IMPORTS.has(imported)) {
              leakedImportViolations.push(
                `${rel}:${lineOf(el)} imports "${imported}" from "@prismshadow/penguin-ui" instead of "@prismshadow/penguin-ui/primitives"`,
              );
            }
          }
        }
      }
    }

    if (!absPath.endsWith(".tsx")) continue;

    const visit = (node) => {
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const opening = ts.isJsxElement(node) ? node.openingElement : node;
        const tag = opening.tagName.getText(sf);

        if (LEGACY_JSX_TAGS.has(tag)) {
          legacyTagViolations.push(`${rel}:${lineOf(opening)} renders legacy <${tag}>`);
        }

        if (tag === "CardHeader") {
          const hasTitleAttr = opening.attributes.properties.some(
            (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "title",
          );
          if (hasTitleAttr) {
            legacyTagViolations.push(
              `${rel}:${lineOf(opening)} renders legacy <CardHeader title=...>`,
            );
          }
        }

        if (tag === "Tabs") {
          const hasItemsAttr = opening.attributes.properties.some(
            (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "items",
          );
          if (hasItemsAttr) {
            legacyTagViolations.push(`${rel}:${lineOf(opening)} renders legacy <Tabs items=...>`);
          }
        }

        // Count migrated compound usages
        if (tag === "Dialog") compoundCounts.Dialog++;
        else if (tag === "AlertDialog") compoundCounts.AlertDialog++;
        else if (tag === "DropdownMenu" || tag === "DropdownMenuList")
          compoundCounts.DropdownMenu++;
        else if (tag === "Alert") compoundCounts.Alert++;
        else if (tag === "AlertStrip") compoundCounts.AlertStrip++;
        else if (tag === "CardTitle" || tag === "CardAction" || tag === "CardContent")
          compoundCounts.CardCompound++;
        else if (tag === "TabsList") compoundCounts.TabsCompound++;
        else if (tag === "Label") compoundCounts.Label++;
        else if (tag === "Separator") compoundCounts.Separator++;

        for (const prop of opening.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === "d" && prop.initializer) {
            const initText = prop.initializer.getText(sf);
            const checkAllTags = group.checkImports || tag === "GlyphIcon" || tag === "IconGlyph";
            if (checkAllTags && /\bICONS\.\w+/.test(initText)) {
              inlineIconsViolations.push(
                `${rel}:${lineOf(prop)} passes inline ICONS.* path (${initText}) on <${tag}>`,
              );
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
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
  console.log(`  Scanned ${g.label.padEnd(28)} ${String(g.files.length).padStart(4)} source files`);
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
