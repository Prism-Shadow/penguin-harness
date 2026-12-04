/**
 * Automatic AST migration of a workbench's legacy `@prismshadow/penguin-ui` TSX pages onto
 * `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`.
 *
 * Compatibility owner: the Workbench maintainers. Keep until 1.0; whoever prepares 1.0 removes
 * `migrate-ui.ts`, `migrate-ui-icons.ts`, their re-exports in `compile-ui.ts`, `PINNED_UI_REVISION_MARKER`
 * in `store.ts`, and the `migrateWorkbenchUi` / `compilePinnedWorkbenchUi` calls in
 * `packages/server/src/workbenches/service.ts` (with their tests) once pre-1.0 Workbenches written
 * against the retired `@prismshadow/penguin-ui` prop wrappers have upgraded.
 *
 * Unlike a workbench's server handler (which compiles against the `.harness/plugin.d.ts` snapshot
 * written when the workbench was created), TSX pages under `ui/` compile against the live page
 * runtime this server carries (./compile-ui.ts, ./ui-runtime.ts). Once the legacy prop-based
 * wrappers (`Modal`, `ConfirmModal`, `Dropdown`, `Menu*`, `Notice*`, `FieldLabel`, `GlyphIcon`)
 * and `ICONS` are retired from `@prismshadow/penguin-ui`, an older user-authored or imported
 * workbench whose `ui/*.tsx` still names them would fail `compileWorkbenchUi` on reload or import.
 *
 * Guarantees enforced on every migration:
 *   1. **Capability gate**: runs only when `runtime.manifest.imports` provides both
 *      `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`.
 *   2. **Pre-flight compile gate in hidden dot-prefixed staging**: transformed files are staged in
 *      `.migrate-ui.penguin-tmp*` (invisible to `listFolders` / `isWorkbenchId`) and checked with
 *      `compileWorkbenchUi` before touching `folder.dir`. Any remaining diagnostic aborts cleanly.
 *   3. **Mandatory version-history backup & race-free transactional publish**: serialized per
 *      folder via `withWorkbenchDirLock`, full source tree re-enumerated before and after
 *      `beforeWrite`, aborting if `beforeWrite` throws or any file changed/appeared, and replacing
 *      files through a move-and-undo batch that verifies displaced bytes and preserves file modes.
 *   4. **Rollback preservation**: when a user rolls back to the pre-migration revision,
 *      `compilePinnedWorkbenchUi` compiles a migrated build into `.build/<revision>/ui/` while
 *      leaving the restored source bytes on disk untouched.
 */
import { createHash, randomBytes } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { BUILD_DIR, WorkbenchCompileError } from "./compile.js";
import { compileWorkbenchUi, type UiBuild } from "./compile-ui.js";
import { removeLeftovers } from "./leftovers.js";
import { ICON_KEY_TO_COMPONENT, ICON_KEY_TO_PATH } from "./migrate-ui-icons.js";
import type { SourceFile as RepoSourceFile } from "./repo.js";
import {
  readFolder,
  readLoadedSource,
  readPinnedUiRevision,
  TMP_SUFFIX,
  UI_DIR,
  withWorkbenchDirLock,
  type WorkbenchFolder,
} from "./store.js";
import type { UiRuntime } from "./ui-runtime.js";

type TypeScript = typeof import("typescript");
type TsNode = import("typescript").Node;
type TsSourceFile = import("typescript").SourceFile;
type TsJsxAttributeLike = import("typescript").JsxAttributeLike;
type TsJsxChild = import("typescript").JsxChild;
type TsJsxElement = import("typescript").JsxElement;
type TsJsxSelfClosingElement = import("typescript").JsxSelfClosingElement;

const ROOT_SPEC = "@prismshadow/penguin-ui";
const PRIMITIVES_SPEC = "@prismshadow/penguin-ui/primitives";
const ICONS_SPEC = "@prismshadow/penguin-ui/icons";
const SOURCE = /\.tsx?$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const MIGRATE_STAGING_PREFIX = `.migrate-ui${TMP_SUFFIX}`;
const PUBLISH_STAGING_PREFIX = `.migrate-publish${TMP_SUFFIX}`;

/**
 * Root exports whose names also exist in `/icons` (or `/primitives` with a different meaning),
 * and must never be blindly redirected by spelling alone.
 */
const PROTECTED_ROOT_EXPORTS = new Set([
  "AppWindow",
  "ImageIcon",
  "ActivityIcon",
  "PlusIcon",
  "DownloadIcon",
  "UploadIcon",
  "CheckIcon",
  "CloseIcon",
  "ChevronDown",
  "Gauge",
]);

const LEGACY_VALUE_IMPORTS = new Set([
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

const LEGACY_SYNTHETIC_TYPES: Readonly<Record<string, { reactTypes: string[]; body: string }>> = {
  NoticeStripTone: {
    reactTypes: [],
    body: '"info" | "success" | "attention" | "danger" | "neutral"',
  },
  NoticeVariant: {
    reactTypes: [],
    body: '"strip" | "callout" | "inline" | "banner"',
  },
  NoticeAction: {
    reactTypes: [],
    body: "{ label: string; onClick: () => void; ariaLabel?: string; busy?: boolean; disabled?: boolean }",
  },
  NoticeDismiss: {
    reactTypes: [],
    body: "{ onClick: () => void; label?: string; ariaLabel?: string; disabled?: boolean }",
  },
  NoticeProps: {
    reactTypes: ["ReactNode"],
    body: '{ tone: "info" | "success" | "attention" | "danger" | "neutral"; variant?: "strip" | "callout" | "inline" | "banner"; title?: ReactNode; glyph?: string | ReactNode; dismiss?: { onClick: () => void; label?: string; ariaLabel?: string; disabled?: boolean }; retry?: { label: string; onClick: () => void; ariaLabel?: string; busy?: boolean; disabled?: boolean }; action?: { label: string; onClick: () => void; ariaLabel?: string; busy?: boolean; disabled?: boolean }; role?: "alert" | "status"; className?: string; children: ReactNode }',
  },
  ModalProps: {
    reactTypes: ["ReactNode"],
    body: "{ open: boolean; title: string; titleInfo?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; widthClass?: string; headerless?: boolean; bare?: boolean; fullScreenOnPhone?: boolean; closeLabel?: string }",
  },
  ConfirmModalProps: {
    reactTypes: ["ReactNode"],
    body: '{ open: boolean; title: string; onClose: () => void; onConfirm: () => void; confirmLabel: string; cancelLabel: string; confirmDisabled?: boolean; secondaryLabel?: string; onSecondary?: () => void; tone?: "danger" | "primary"; glyph?: string; busy?: boolean; widthClass?: string; children: ReactNode }',
  },
  DropdownProps: {
    reactTypes: ["CSSProperties", "ReactNode"],
    body: '{ button: ReactNode; open: boolean; setOpen: (v: boolean) => void; children: ReactNode; menuClass?: string; menuStyle?: CSSProperties; className?: string; portal?: { direction: "up" | "down"; align: "left" | "right" } }',
  },
  MenuProps: {
    reactTypes: ["ReactNode"],
    body: '{ label?: string; density?: "sm" | "md"; className?: string; children: ReactNode }',
  },
  MenuItemProps: {
    reactTypes: ["ReactNode"],
    body: '{ label: ReactNode; onSelect?: () => void; glyph?: string | ReactNode; description?: ReactNode; trailing?: ReactNode; danger?: boolean; checked?: boolean; disabled?: boolean; href?: string; download?: string; density?: "sm" | "md"; role?: "menuitem" | "menuitemcheckbox" | "menuitemradio" | "option"; className?: string; tabIndex?: number; "aria-label"?: string; "aria-labelledby"?: string; "aria-describedby"?: string; [attr: `data-${string}`]: string | number | boolean | undefined }',
  },
  MenuRadioItemProps: {
    reactTypes: ["ReactNode"],
    body: '{ label: ReactNode; checked: boolean; onSelect?: () => void; glyph?: string | ReactNode; description?: ReactNode; trailing?: ReactNode; danger?: boolean; href?: string; download?: string; disabled?: boolean; density?: "sm" | "md"; role?: "menuitem" | "menuitemcheckbox" | "menuitemradio" | "option"; className?: string; tabIndex?: number; "aria-label"?: string; "aria-labelledby"?: string; "aria-describedby"?: string; [attr: `data-${string}`]: string | number | boolean | undefined }',
  },
  GlyphIconProps: {
    reactTypes: [],
    body: "{ d: string; size?: number; className?: string; filled?: boolean; decor?: string }",
  },
  IconName: {
    reactTypes: [],
    body: Object.keys(ICON_KEY_TO_PATH)
      .map((k) => JSON.stringify(k))
      .join(" | "),
  },
};

const LEGACY_REMOVED_IMPORTS = new Set([
  ...LEGACY_VALUE_IMPORTS,
  ...Object.keys(LEGACY_SYNTHETIC_TYPES),
]);

const IMPORT_RENAMES: Readonly<Record<string, { target: "primitives" | "icons"; name: string }>> = {
  NoticeStripTone: { target: "primitives", name: "AlertStripTone" },
  NoticeVariant: { target: "primitives", name: "AlertVariant" },
  NoticeAction: { target: "primitives", name: "AlertAction" },
  NoticeDismiss: { target: "primitives", name: "AlertDismiss" },
  TableHead: { target: "primitives", name: "TableHeader" },
  TableHeadProps: { target: "primitives", name: "TableHeaderProps" },
};

const KNOWN_MODAL_ATTRS = new Set([
  "key",
  "children",
  "open",
  "onClose",
  "title",
  "titleInfo",
  "footer",
  "widthClass",
  "headerless",
  "bare",
  "fullScreenOnPhone",
  "closeLabel",
]);

const KNOWN_CONFIRM_MODAL_ATTRS = new Set([
  "key",
  "children",
  "open",
  "title",
  "onClose",
  "onConfirm",
  "confirmLabel",
  "cancelLabel",
  "confirmDisabled",
  "secondaryLabel",
  "onSecondary",
  "tone",
  "glyph",
  "busy",
  "widthClass",
]);

const KNOWN_DROPDOWN_ATTRS = new Set([
  "key",
  "children",
  "button",
  "open",
  "setOpen",
  "menuClass",
  "menuStyle",
  "className",
  "portal",
  "anchorRect",
  "anchorElement",
  "anchorOwner",
  "returnFocus",
  "onEscape",
  "focusOnOpen",
]);

const KNOWN_CARD_HEADER_ATTRS = new Set([
  "key",
  "title",
  "description",
  "actions",
  "level",
  "info",
  "className",
]);

const KNOWN_TABS_ATTRS = new Set(["key", "items", "active", "onChange", "className"]);
const FOLDABLE_MENU_ATTRS = new Set(["label", "density", "className"]);

export interface RuntimeSurface {
  primitives: Set<string>;
  icons: Set<string>;
  /** Whether `AlertDialogContentProps.glyph` accepts `ReactNode` (vs `string` only). */
  alertDialogAcceptsNodeGlyph?: boolean;
  /** Whether `NamedIconProps` declares `decor?: ...`. */
  iconAcceptsDecor?: boolean;
  /** Whether `Tabs` accepts a type parameter `Tabs<K extends string = string>`. */
  tabsGeneric?: boolean;
}

export interface TransformContext {
  /** Maps `"<resolvedUiRel>:<exportedName>"` -> original `@prismshadow/penguin-ui` symbol name. */
  localBarrelExports?: ReadonlyMap<string, string>;
}

const surfaceCache = new WeakMap<UiRuntime, RuntimeSurface>();

/** Collects exported declaration names from a rolled-up `.d.ts` file without booting a full program. */
function collectDeclaredExports(ts: TypeScript, dtsText: string): Set<string> {
  const out = new Set<string>();
  const sf = ts.createSourceFile("surface.d.ts", dtsText, ts.ScriptTarget.ES2022, true);
  const hasExportModifier = (node: TsNode): boolean =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false);

  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      for (const el of stmt.exportClause.elements) out.add(el.name.text);
    } else if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) out.add(decl.name.text);
      }
    } else if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isEnumDeclaration(stmt)) &&
      hasExportModifier(stmt) &&
      stmt.name
    ) {
      out.add(stmt.name.text);
    }
  }
  return out;
}

function detectAlertDialogNodeGlyph(dtsText: string): boolean {
  const m = dtsText.match(/AlertDialogContent[\s\S]{0,450}?glyph\?:\s*([^;\n}]+)/);
  return m !== null && /ReactNode|ReactElement/.test(m[1] ?? "");
}

function detectIconDecor(dtsText: string): boolean {
  return /\bdecor\?:/.test(dtsText);
}

function detectTabsGeneric(dtsText: string): boolean {
  return /\bfunction\s+Tabs\s*</.test(dtsText) || /\bconst\s+Tabs\s*:\s*</.test(dtsText);
}

function runtimeSurface(ts: TypeScript, runtime: UiRuntime): RuntimeSurface | null {
  if (
    runtime.manifest.imports[PRIMITIVES_SPEC] === undefined ||
    runtime.manifest.imports[ICONS_SPEC] === undefined
  ) {
    return null;
  }
  const cached = surfaceCache.get(runtime);
  if (cached !== undefined) return cached;
  const types = runtime.types();
  const primBytes = types.get("node_modules/@prismshadow/penguin-ui/primitives.d.ts");
  const iconBytes = types.get("node_modules/@prismshadow/penguin-ui/icons.d.ts");
  if (!primBytes || !iconBytes) return null;
  const primText = Buffer.from(primBytes).toString("utf8");
  const iconText = Buffer.from(iconBytes).toString("utf8");
  const parsed: RuntimeSurface = {
    primitives: collectDeclaredExports(ts, primText),
    icons: collectDeclaredExports(ts, iconText),
    alertDialogAcceptsNodeGlyph: detectAlertDialogNodeGlyph(primText),
    iconAcceptsDecor: detectIconDecor(iconText),
    tabsGeneric: detectTabsGeneric(primText),
  };
  surfaceCache.set(runtime, parsed);
  return parsed;
}

/** Collects every identifier token appearing anywhere in `sf` (for guaranteed collision-free aliases). */
function collectAllFileIdentifiers(ts: TypeScript, sf: TsSourceFile): Set<string> {
  const ids = new Set<string>();
  const walk = (node: TsNode) => {
    if (ts.isIdentifier(node)) ids.add(node.text);
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return ids;
}

/** Collects unshadowed top-level non-import identifier references across a parsed file's statements. */
function collectTopLevelBodyIdentifiers(
  ts: TypeScript,
  sf: TsSourceFile,
  topLevelNonUiDeclared: ReadonlySet<string>,
): Set<string> {
  const refs = new Set<string>();
  const walk = (node: TsNode) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      return;
    }
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      if (parent && ts.isPropertyAccessExpression(parent) && parent.name === node) return;
      if (parent && ts.isQualifiedName(parent) && parent.right === node) return;
      if (parent && ts.isPropertyAssignment(parent) && parent.name === node) return;
      if (parent && ts.isPropertySignature(parent) && parent.name === node) return;
      if (parent && ts.isMethodDeclaration(parent) && parent.name === node) return;
      if (parent && ts.isMethodSignature(parent) && parent.name === node) return;
      if (parent && ts.isJsxAttribute(parent) && parent.name === node) return;
      if (isShadowedAt(ts, node, node.text, sf, topLevelNonUiDeclared)) return;
      refs.add(node.text);
      return;
    }
    ts.forEachChild(node, walk);
  };
  for (const stmt of sf.statements) walk(stmt);
  return refs;
}

/** Collects hoisted `var` bindings inside `scopeRoot` without crossing into inner `FunctionLike` boundaries. */
function collectHoistedVarsInScope(ts: TypeScript, scopeRoot: TsNode, out: Set<string>): void {
  const visit = (child: TsNode) => {
    if (child !== scopeRoot && ts.isFunctionLike(child)) return;
    if (ts.isVariableDeclarationList(child) && (child.flags & ts.NodeFlags.BlockScoped) === 0) {
      for (const decl of child.declarations) collectBindingNames(ts, decl.name, out);
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(scopeRoot, visit);
}

function collectBindingNames(
  ts: TypeScript,
  name: import("typescript").BindingName,
  out: Set<string>,
): void {
  if (ts.isIdentifier(name)) {
    out.add(name.text);
  } else {
    for (const el of name.elements) {
      if (!ts.isOmittedExpression(el)) collectBindingNames(ts, el.name, out);
    }
  }
}

function collectStatementsDeclaredNames(
  ts: TypeScript,
  stmts: readonly import("typescript").Statement[],
  out: Set<string>,
  skipUiImports: boolean,
  skipBarrelModules?: ReadonlySet<string>,
): void {
  for (const stmt of stmts) {
    if (ts.isImportDeclaration(stmt)) {
      if (
        skipUiImports &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        (stmt.moduleSpecifier.text === ROOT_SPEC ||
          stmt.moduleSpecifier.text === PRIMITIVES_SPEC ||
          stmt.moduleSpecifier.text === ICONS_SPEC ||
          Boolean(skipBarrelModules?.has(stmt.moduleSpecifier.text)))
      ) {
        continue;
      }
      const clause = stmt.importClause;
      if (!clause) continue;
      if (clause.name) out.add(clause.name.text);
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          out.add(clause.namedBindings.name.text);
        } else {
          for (const el of clause.namedBindings.elements) out.add(el.name.text);
        }
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) collectBindingNames(ts, decl.name, out);
    } else if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isEnumDeclaration(stmt)) &&
      stmt.name
    ) {
      out.add(stmt.name.text);
    }
  }
}

/** Collects all names declared inside nested (non-SourceFile) scopes anywhere in `sf`. */
function collectNestedDeclaredNames(ts: TypeScript, sf: TsSourceFile): Set<string> {
  const out = new Set<string>();
  const visit = (node: TsNode) => {
    if (ts.isFunctionLike(node)) {
      for (const p of node.parameters) collectBindingNames(ts, p.name, out);
      collectHoistedVarsInScope(ts, node, out);
      if (node.typeParameters) {
        for (const tp of node.typeParameters) out.add(tp.name.text);
      }
      if (
        (ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) &&
        node.parent !== sf &&
        node.name
      ) {
        out.add(node.name.text);
      }
    } else if (ts.isClassLike(node)) {
      if (node.parent !== sf && node.name) out.add(node.name.text);
      if (node.typeParameters) {
        for (const tp of node.typeParameters) out.add(tp.name.text);
      }
    } else if (
      (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
      node.typeParameters
    ) {
      for (const tp of node.typeParameters) out.add(tp.name.text);
    } else if (ts.isBlock(node)) {
      collectStatementsDeclaredNames(ts, node.statements, out, false);
    } else if (ts.isCaseBlock(node)) {
      for (const clause of node.clauses) {
        collectStatementsDeclaredNames(ts, clause.statements, out, false);
      }
    } else if (
      (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.initializer)
    ) {
      for (const decl of node.initializer.declarations) collectBindingNames(ts, decl.name, out);
    } else if (ts.isCatchClause(node) && node.variableDeclaration) {
      collectBindingNames(ts, node.variableDeclaration.name, out);
    }
    ts.forEachChild(node, visit);
  };
  for (const stmt of sf.statements) visit(stmt);
  return out;
}

/** True when `identName` is shadowed at `node` by a lexical declaration closer than top-level `sf` imports. */
function isShadowedAt(
  ts: TypeScript,
  node: TsNode,
  identName: string,
  sf: TsSourceFile,
  topLevelNonUiDeclared: ReadonlySet<string>,
): boolean {
  if (topLevelNonUiDeclared.has(identName)) return true;
  const topHoisted = new Set<string>();
  collectHoistedVarsInScope(ts, sf, topHoisted);
  if (topHoisted.has(identName)) return true;

  let cur: TsNode | undefined = node.parent;
  while (cur && cur !== sf) {
    const scopeSet = new Set<string>();
    if (ts.isFunctionLike(cur)) {
      for (const p of cur.parameters) collectBindingNames(ts, p.name, scopeSet);
      // In ES2015+, `var` declarations inside `cur.body` live in a separate inner lexical
      // environment from parameter default expressions (`function f(x = Foo) { var Foo = 1; }`).
      if ("body" in cur && cur.body && node.pos >= cur.body.pos && node.end <= cur.body.end) {
        collectHoistedVarsInScope(ts, cur.body, scopeSet);
      }
      if (cur.typeParameters) {
        for (const tp of cur.typeParameters) scopeSet.add(tp.name.text);
      }
      if (ts.isFunctionExpression(cur) && cur.name) scopeSet.add(cur.name.text);
    } else if (ts.isClassExpression(cur) && cur.name) {
      scopeSet.add(cur.name.text);
    } else if (ts.isBlock(cur)) {
      collectStatementsDeclaredNames(ts, cur.statements, scopeSet, false);
    } else if (ts.isCaseBlock(cur)) {
      for (const cl of cur.clauses)
        collectStatementsDeclaredNames(ts, cl.statements, scopeSet, false);
    } else if (
      (ts.isForStatement(cur) || ts.isForInStatement(cur) || ts.isForOfStatement(cur)) &&
      cur.initializer &&
      ts.isVariableDeclarationList(cur.initializer)
    ) {
      for (const decl of cur.initializer.declarations) collectBindingNames(ts, decl.name, scopeSet);
    } else if (ts.isCatchClause(cur) && cur.variableDeclaration) {
      collectBindingNames(ts, cur.variableDeclaration.name, scopeSet);
    }
    if (scopeSet.has(identName)) return true;
    cur = cur.parent;
  }
  return false;
}

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "\u00a9",
  reg: "\u00ae",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  middot: "\u00b7",
};

/** Decodes HTML character references inside a JSX `StringLiteral` attribute (`title="Fish &amp; Chips"`). */
function decodeJsxAttributeEntities(rawText: string): string {
  if (!rawText.includes("&")) return rawText;
  return rawText.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*));/g,
    (full, dec, hex, named) => {
      if (dec !== undefined) {
        const cp = Number.parseInt(dec, 10);
        return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      if (hex !== undefined) {
        const cp = Number.parseInt(hex, 16);
        return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      if (named !== undefined && Object.hasOwn(NAMED_HTML_ENTITIES, named)) {
        return NAMED_HTML_ENTITIES[named]!;
      }
      return full;
    },
  );
}

/** Safely formats a decoded JS string value for emission as JSX child content. */
function stringToJsxChild(str: string): string {
  if (
    str.length > 0 &&
    str === str.trim() &&
    !/  /.test(str) &&
    /^[A-Za-z0-9 .,!?:;'"()\-_/]+$/.test(str)
  ) {
    return str;
  }
  return `{${JSON.stringify(str)}}`;
}

/** Safely formats a decoded JS string value as a JSX attribute initializer (`="plain"` or `={"..."}`). */
function stringToJsxAttrRhs(str: string): string {
  if (/^[A-Za-z0-9 .,!?:;'()\-_/]*$/.test(str)) {
    return `=${JSON.stringify(str)}`;
  }
  return `={${JSON.stringify(str)}}`;
}

/** True only for true compile-time constants / function literals that cannot change if children mutate a variable. */
function isPureConstantExpr(ts: TypeScript, node: TsNode | undefined): boolean {
  if (!node) return true;
  if (
    ts.isStringLiteralLike(node) ||
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword ||
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node)
  ) {
    return true;
  }
  return false;
}

function resolveRelativeUiSpec(fromRel: string, spec: string): string | null {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  if (!resolved.startsWith(`${UI_DIR}/`)) return null;
  return resolved.replace(/\.[cm]?js$/, "");
}

function stripSourceExt(rel: string): string {
  return rel.replace(/\.[cm]?tsx?$/, "");
}

interface AttrInfo {
  name: string;
  rawAttr: string;
  attrRhs: string;
  exprText: string;
  asChildText: string;
  isStringLiteral: boolean;
  /** True when the value is statically guaranteed to be non-nullish and truthy (JSX element/fragment or non-empty string literal). */
  isStaticTruthy: boolean;
  /** True when statically guaranteed `!== undefined` (any string/number/boolean literal or JSX element/fragment or arrow fn). */
  isStaticDefined: boolean;
  staticBoolean: boolean | null;
  isPureRepeatable: boolean;
  rawInitializerNode?: TsNode;
}

/** Transforms a single TSX/TS workbench UI file; returns `null` when no migration applies. */
export function transformWorkbenchUiSource(
  ts: TypeScript,
  sourceText: string,
  fileName: string,
  surface: RuntimeSurface,
  ctx: TransformContext = {},
): string | null {
  const hasDirectUiRef = sourceText.includes(ROOT_SPEC);
  const hasBarrelMap = (ctx.localBarrelExports?.size ?? 0) > 0;
  if (!hasDirectUiRef && !hasBarrelMap) return null;

  const isTsx = fileName.endsWith(".tsx");
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const allFileIdentifiers = collectAllFileIdentifiers(ts, sf);
  const topLevelNonUiDeclared = new Set<string>();
  collectStatementsDeclaredNames(ts, sf.statements, topLevelNonUiDeclared, true);
  const nestedDeclared = collectNestedDeclaredNames(ts, sf);

  // Pre-scan `@prismshadow/penguin-ui*` imports AND local `./kit.js` barrel imports
  const localToRootImported = new Map<string, string>();
  const rootImportLocalsAll = new Map<string, { imported: string; typeOnly: boolean }>();
  const existingPrimLocalByImported = new Map<string, string>();
  const existingIconLocalByImported = new Map<string, string>();
  let rootNamespaceLocal: string | null = null;
  let rootTypeNamespaceLocal: string | null = null;
  const addedTypePrimitives = new Map<string, string>(); // imported -> local
  const addedTypeIcons = new Map<string, string>(); // imported -> local
  const inlineSyntheticTypes = new Map<string, { reactTypes: string[]; body: string }>(); // local -> def
  const barrelImportedLocals = new Map<
    string,
    {
      stmt: import("typescript").ImportDeclaration;
      imported: string;
      rootSymbol: string;
      typeOnly: boolean;
    }
  >();

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    const clause = stmt.importClause;
    if (!clause) continue;

    if (mod === ROOT_SPEC && clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
      if (!clause.isTypeOnly) rootNamespaceLocal = clause.namedBindings.name.text;
      rootTypeNamespaceLocal = clause.namedBindings.name.text;
      rootImportLocalsAll.set(clause.namedBindings.name.text, {
        imported: "*",
        typeOnly: clause.isTypeOnly,
      });
      continue;
    }

    if (
      (mod === ROOT_SPEC || mod === PRIMITIVES_SPEC || mod === ICONS_SPEC) &&
      !clause.name &&
      clause.namedBindings &&
      ts.isNamedImports(clause.namedBindings)
    ) {
      for (const el of clause.namedBindings.elements) {
        const imported = (el.propertyName ?? el.name).text;
        const local = el.name.text;
        const typeOnly = clause.isTypeOnly || el.isTypeOnly;
        if (mod === ROOT_SPEC) {
          rootImportLocalsAll.set(local, { imported, typeOnly });
          if (!typeOnly) localToRootImported.set(local, imported);
        } else if (mod === PRIMITIVES_SPEC) {
          rootImportLocalsAll.set(local, { imported, typeOnly });
          if (!typeOnly && /^[A-Z]/.test(local) && !nestedDeclared.has(local)) {
            existingPrimLocalByImported.set(imported, local);
          }
        } else if (mod === ICONS_SPEC) {
          rootImportLocalsAll.set(local, { imported, typeOnly });
          if (!typeOnly && /^[A-Z]/.test(local) && !nestedDeclared.has(local)) {
            existingIconLocalByImported.set(imported, local);
          }
        }
      }
      continue;
    }

    if (hasBarrelMap && clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      const targetStem = resolveRelativeUiSpec(fileName, mod);
      if (targetStem !== null && ctx.localBarrelExports) {
        for (const el of clause.namedBindings.elements) {
          const imported = (el.propertyName ?? el.name).text;
          const local = el.name.text;
          const typeOnly = clause.isTypeOnly || el.isTypeOnly;
          const rootSym = ctx.localBarrelExports.get(`${targetStem}:${imported}`);
          if (rootSym !== undefined) {
            barrelImportedLocals.set(local, { stmt, imported, rootSymbol: rootSym, typeOnly });
            topLevelNonUiDeclared.delete(local);
            if (!typeOnly) localToRootImported.set(local, rootSym);
          }
        }
      }
    }
  }

  const addedPrimitives = new Map<string, string>(); // imported -> local
  const addedIcons = new Map<string, string>(); // imported -> local
  const allocatedAliases = new Set<string>();
  let tempVarCounter = 0;
  let touchedJsx = false;

  function freshTempVar(prefix = "__ui_v"): string {
    let candidate = `${prefix}${tempVarCounter++}`;
    while (
      allFileIdentifiers.has(candidate) ||
      allocatedAliases.has(candidate) ||
      topLevelNonUiDeclared.has(candidate) ||
      nestedDeclared.has(candidate)
    ) {
      candidate = `${prefix}${tempVarCounter++}`;
    }
    allocatedAliases.add(candidate);
    return candidate;
  }

  function canUseDirectName(targetKind: "primitives" | "icons", imported: string): boolean {
    if (!/^[A-Z]/.test(imported)) return false;
    if (topLevelNonUiDeclared.has(imported) || nestedDeclared.has(imported)) return false;
    if (allocatedAliases.has(imported)) return false;
    const rootEntry = rootImportLocalsAll.get(imported);
    if (rootEntry !== undefined) {
      if (rootEntry.typeOnly) return false;
      // If `imported` was used as a local alias for a DIFFERENT symbol (e.g. `import { Modal as Dialog }`),
      // never reuse `Dialog` directly, as `Modal as Dialog` might remain if another call bails out!
      if (rootEntry.imported !== imported) return false;
      if (PROTECTED_ROOT_EXPORTS.has(rootEntry.imported)) return false;
      if (targetKind === "primitives" && !surface.primitives.has(imported)) return false;
      if (targetKind === "icons" && !surface.icons.has(imported)) return false;
    }
    const barrelEntry = barrelImportedLocals.get(imported);
    if (barrelEntry !== undefined) {
      if (barrelEntry.typeOnly || barrelEntry.rootSymbol !== imported) return false;
    }
    return true;
  }

  function allocateSafeComponentLocal(
    targetKind: "primitives" | "icons",
    imported: string,
  ): string {
    if (canUseDirectName(targetKind, imported)) {
      allocatedAliases.add(imported);
      return imported;
    }
    let candidate = `__Ui_${imported}`;
    let n = 2;
    while (
      allFileIdentifiers.has(candidate) ||
      allocatedAliases.has(candidate) ||
      topLevelNonUiDeclared.has(candidate) ||
      nestedDeclared.has(candidate)
    ) {
      candidate = `__Ui_${imported}_${n++}`;
    }
    allocatedAliases.add(candidate);
    return candidate;
  }

  function usePrim(imported: string): string {
    const existing = addedPrimitives.get(imported);
    if (existing !== undefined) return existing;
    const fromPrimImport = existingPrimLocalByImported.get(imported);
    if (
      fromPrimImport !== undefined &&
      !topLevelNonUiDeclared.has(fromPrimImport) &&
      !nestedDeclared.has(fromPrimImport)
    ) {
      addedPrimitives.set(imported, fromPrimImport);
      return fromPrimImport;
    }
    const local = allocateSafeComponentLocal("primitives", imported);
    addedPrimitives.set(imported, local);
    return local;
  }

  function useIcon(imported: string): string {
    const existing = addedIcons.get(imported);
    if (existing !== undefined) return existing;
    const fromIconImport = existingIconLocalByImported.get(imported);
    if (
      fromIconImport !== undefined &&
      !topLevelNonUiDeclared.has(fromIconImport) &&
      !nestedDeclared.has(fromIconImport)
    ) {
      addedIcons.set(imported, fromIconImport);
      return fromIconImport;
    }
    const local = allocateSafeComponentLocal("icons", imported);
    addedIcons.set(imported, local);
    return local;
  }

  /** Resolves a JSX tag (`Modal` or `UI.Modal`) at `node` to its canonical `@prismshadow/penguin-ui` export name, or `null` if shadowed / unrelated. */
  function resolveRootJsxTag(
    tagNameNode: import("typescript").JsxTagNameExpression,
  ): string | null {
    if (ts.isIdentifier(tagNameNode)) {
      const text = tagNameNode.text;
      const mapped = localToRootImported.get(text);
      if (mapped === undefined) return null;
      if (isShadowedAt(ts, tagNameNode, text, sf, topLevelNonUiDeclared)) return null;
      return mapped;
    }
    if (
      ts.isPropertyAccessExpression(tagNameNode) &&
      ts.isIdentifier(tagNameNode.expression) &&
      rootNamespaceLocal !== null &&
      tagNameNode.expression.text === rootNamespaceLocal &&
      !isShadowedAt(ts, tagNameNode, rootNamespaceLocal, sf, topLevelNonUiDeclared)
    ) {
      return tagNameNode.name.text;
    }
    return null;
  }

  function isRootIconsObject(expr: TsNode): boolean {
    if (ts.isIdentifier(expr)) {
      return (
        localToRootImported.get(expr.text) === "ICONS" &&
        !isShadowedAt(ts, expr, expr.text, sf, topLevelNonUiDeclared)
      );
    }
    if (
      ts.isPropertyAccessExpression(expr) &&
      ts.isIdentifier(expr.expression) &&
      rootNamespaceLocal !== null &&
      expr.expression.text === rootNamespaceLocal &&
      expr.name.text === "ICONS" &&
      !isShadowedAt(ts, expr, rootNamespaceLocal, sf, topLevelNonUiDeclared)
    ) {
      return true;
    }
    return false;
  }

  function resolveStaticIconKey(exprNode: TsNode | undefined): string | null {
    if (!exprNode) return null;
    if (ts.isPropertyAccessExpression(exprNode) && isRootIconsObject(exprNode.expression)) {
      return exprNode.name.text;
    }
    if (
      ts.isElementAccessExpression(exprNode) &&
      isRootIconsObject(exprNode.expression) &&
      ts.isStringLiteralLike(exprNode.argumentExpression)
    ) {
      return exprNode.argumentExpression.text;
    }
    return null;
  }

  /** Rewrites standalone expressions and qualified type names (`UI.Button`, `UI.ModalProps`, `ICONS.trash`). */
  function transformNonJsxNode(node: TsNode): string | null {
    // Rewrite `UI.<Type>` qualified type names (`import * as UI` or `import type * as UI`)
    if (
      rootTypeNamespaceLocal !== null &&
      ts.isQualifiedName(node) &&
      ts.isIdentifier(node.left) &&
      node.left.text === rootTypeNamespaceLocal &&
      !isShadowedAt(ts, node, rootTypeNamespaceLocal, sf, topLevelNonUiDeclared)
    ) {
      const member = node.right.text;
      if (PROTECTED_ROOT_EXPORTS.has(member)) return null;
      const renamed = IMPORT_RENAMES[member];
      if (renamed) {
        const destSet = renamed.target === "primitives" ? surface.primitives : surface.icons;
        if (destSet.has(renamed.name)) {
          const destMap = renamed.target === "primitives" ? addedTypePrimitives : addedTypeIcons;
          let local = destMap.get(renamed.name);
          if (!local) {
            local = freshTempVar(`__UiType_${renamed.name}_`);
            destMap.set(renamed.name, local);
          }
          touchedJsx = true;
          return local;
        }
      }
      if (Object.hasOwn(LEGACY_SYNTHETIC_TYPES, member)) {
        let existingAlias: string | undefined;
        for (const [k, v] of inlineSyntheticTypes) {
          if (v === LEGACY_SYNTHETIC_TYPES[member]) existingAlias = k;
        }
        if (!existingAlias) {
          existingAlias = freshTempVar(`__UiType_${member}_`);
          inlineSyntheticTypes.set(existingAlias, LEGACY_SYNTHETIC_TYPES[member]!);
        }
        touchedJsx = true;
        return existingAlias;
      }
      if (surface.primitives.has(member)) {
        let local = addedTypePrimitives.get(member);
        if (!local) {
          local = freshTempVar(`__UiType_${member}_`);
          addedTypePrimitives.set(member, local);
        }
        touchedJsx = true;
        return local;
      }
      if (surface.icons.has(member)) {
        let local = addedTypeIcons.get(member);
        if (!local) {
          local = freshTempVar(`__UiType_${member}_`);
          addedTypeIcons.set(member, local);
        }
        touchedJsx = true;
        return local;
      }
      return null;
    }

    // Replace standalone `ICONS.<key>` or `ICONS["<key>"]` value lookups with the SVG path literal
    // so `ICONS` never stays imported from `@prismshadow/penguin-ui` after root retirement.
    const iconKey = resolveStaticIconKey(node);
    if (iconKey !== null && Object.hasOwn(ICON_KEY_TO_PATH, iconKey)) {
      touchedJsx = true;
      return JSON.stringify(ICON_KEY_TO_PATH[iconKey]!);
    }
    // Rewrite dynamic `UI.ICONS[expr]` into an inline lookup so `UI.ICONS` does not stay on retired root.
    if (
      rootNamespaceLocal !== null &&
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === rootNamespaceLocal &&
      node.name.text === "ICONS" &&
      node.parent &&
      ts.isElementAccessExpression(node.parent) &&
      node.parent.expression === node &&
      !ts.isStringLiteralLike(node.parent.argumentExpression) &&
      !isShadowedAt(ts, node, rootNamespaceLocal, sf, topLevelNonUiDeclared)
    ) {
      touchedJsx = true;
      return `(${JSON.stringify(ICON_KEY_TO_PATH)} as const)`;
    }
    // Rewrite `UI.<Export>` property accesses for namespace imports (`import * as UI from "@prismshadow/penguin-ui"`).
    if (
      rootNamespaceLocal !== null &&
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === rootNamespaceLocal &&
      !isShadowedAt(ts, node, rootNamespaceLocal, sf, topLevelNonUiDeclared)
    ) {
      // Skip if this PropertyAccessExpression is a JSX tag name (handled by `transformJsxNode`)
      // or `UI.ICONS` inside `UI.ICONS.foo` (handled by parent `resolveStaticIconKey`).
      const parent = node.parent;
      if (
        parent &&
        (ts.isJsxOpeningElement(parent) ||
          ts.isJsxClosingElement(parent) ||
          ts.isJsxSelfClosingElement(parent)) &&
        parent.tagName === node
      ) {
        return null;
      }
      if (
        parent &&
        (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
        parent.expression === node
      ) {
        return null;
      }
      const member = node.name.text;
      if (PROTECTED_ROOT_EXPORTS.has(member)) return null;
      const renamed = IMPORT_RENAMES[member];
      if (renamed && renamed.target === "primitives" && surface.primitives.has(renamed.name)) {
        touchedJsx = true;
        return usePrim(renamed.name);
      }
      if (surface.primitives.has(member)) {
        touchedJsx = true;
        return usePrim(member);
      }
      if (surface.icons.has(member)) {
        touchedJsx = true;
        return useIcon(member);
      }
    }
    return null;
  }

  /** Recursively rewrites `node` (including `node` itself) and returns its updated source slice. */
  function rewriteSlice(node: TsNode): string {
    const directJsx = transformJsxNode(node);
    if (directJsx !== null) return directJsx;
    const directExpr = transformNonJsxNode(node);
    if (directExpr !== null) return directExpr;

    const patches: { start: number; end: number; text: string }[] = [];
    const visitChildren = (parent: TsNode) => {
      ts.forEachChild(parent, (child) => {
        const replaced = transformJsxNode(child) ?? transformNonJsxNode(child);
        if (replaced !== null) {
          patches.push({ start: child.getStart(sf), end: child.getEnd(), text: replaced });
        } else {
          visitChildren(child);
        }
      });
    };
    visitChildren(node);
    if (patches.length === 0) return sourceText.slice(node.getStart(sf), node.getEnd());
    patches.sort((a, b) => b.start - a.start);
    let out = sourceText.slice(node.getStart(sf), node.getEnd());
    const base = node.getStart(sf);
    for (const p of patches) {
      out = out.slice(0, p.start - base) + p.text + out.slice(p.end - base);
    }
    return out;
  }

  function parseAttrs(properties: readonly TsJsxAttributeLike[]): {
    hasSpread: boolean;
    hasUnsupportedAttr: boolean;
    map: Map<string, AttrInfo>;
    order: AttrInfo[];
  } {
    const map = new Map<string, AttrInfo>();
    const order: AttrInfo[] = [];
    let hasSpread = false;
    let hasUnsupportedAttr = false;
    for (const prop of properties) {
      if (ts.isJsxSpreadAttribute(prop)) {
        hasSpread = true;
        continue;
      }
      const name = prop.name.getText(sf);
      if (map.has(name)) {
        hasUnsupportedAttr = true;
        continue;
      }
      if (!prop.initializer) {
        const info: AttrInfo = {
          name,
          rawAttr: name,
          attrRhs: "",
          exprText: "true",
          asChildText: "{true}",
          isStringLiteral: false,
          isStaticTruthy: true,
          isStaticDefined: true,
          staticBoolean: true,
          isPureRepeatable: true,
        };
        map.set(name, info);
        order.push(info);
        continue;
      }
      if (ts.isStringLiteral(prop.initializer)) {
        const strVal = decodeJsxAttributeEntities(prop.initializer.text);
        const safeRhs = stringToJsxAttrRhs(strVal);
        const info: AttrInfo = {
          name,
          rawAttr: `${name}${safeRhs}`,
          attrRhs: safeRhs,
          exprText: JSON.stringify(strVal),
          asChildText: stringToJsxChild(strVal),
          isStringLiteral: true,
          isStaticTruthy: strVal.length > 0,
          isStaticDefined: true,
          staticBoolean: null,
          isPureRepeatable: true,
          rawInitializerNode: prop.initializer,
        };
        map.set(name, info);
        order.push(info);
      } else if (
        ts.isJsxElement(prop.initializer) ||
        ts.isJsxSelfClosingElement(prop.initializer) ||
        ts.isJsxFragment(prop.initializer)
      ) {
        const rawJsxText = rewriteSlice(prop.initializer);
        // If a nested JSX rewrite (e.g. `ConfirmModal` IIFE) wrapped itself in `{...}` because
        // `prop` is a `JsxAttribute`, unwrap that outer brace pair before storing `exprText` / `rawAttr`.
        const jsxText =
          rawJsxText.startsWith("{") && rawJsxText.endsWith("}")
            ? rawJsxText.slice(1, -1)
            : rawJsxText;
        const info: AttrInfo = {
          name,
          rawAttr: `${name}={${jsxText}}`,
          attrRhs: `={${jsxText}}`,
          exprText: jsxText,
          asChildText: jsxText,
          isStringLiteral: false,
          isStaticTruthy: true,
          isStaticDefined: true,
          staticBoolean: null,
          isPureRepeatable: false,
          rawInitializerNode: prop.initializer,
        };
        map.set(name, info);
        order.push(info);
      } else if (ts.isJsxExpression(prop.initializer)) {
        if (!prop.initializer.expression) {
          hasUnsupportedAttr = true;
          continue;
        }
        const exprNode = prop.initializer.expression;
        // Capture static icon key BEFORE `rewriteSlice(exprNode)` replaces `ICONS.foo` with path string!
        const expr = rewriteSlice(exprNode);
        const staticBoolean =
          exprNode.kind === ts.SyntaxKind.TrueKeyword
            ? true
            : exprNode.kind === ts.SyntaxKind.FalseKeyword
              ? false
              : null;
        const isJsxExpr =
          ts.isJsxElement(exprNode) ||
          ts.isJsxSelfClosingElement(exprNode) ||
          ts.isJsxFragment(exprNode);
        const isLitString = ts.isStringLiteralLike(exprNode);
        const isStaticDefined =
          isJsxExpr ||
          isLitString ||
          ts.isNumericLiteral(exprNode) ||
          staticBoolean !== null ||
          ts.isArrowFunction(exprNode) ||
          ts.isFunctionExpression(exprNode);
        const info: AttrInfo = {
          name,
          rawAttr: `${name}={${expr}}`,
          attrRhs: `={${expr}}`,
          exprText: expr,
          asChildText: isLitString ? stringToJsxChild(exprNode.text) : `{${expr}}`,
          isStringLiteral: false,
          isStaticTruthy:
            isJsxExpr || (isLitString && exprNode.text.length > 0) || staticBoolean === true,
          isStaticDefined,
          staticBoolean,
          isPureRepeatable: isPureConstantExpr(ts, exprNode),
          rawInitializerNode: exprNode,
        };
        map.set(name, info);
        order.push(info);
      } else {
        hasUnsupportedAttr = true;
      }
    }
    return { hasSpread, hasUnsupportedAttr, map, order };
  }

  function rewriteChildren(children: readonly TsJsxChild[]): string {
    return children
      .map((child) => {
        if (ts.isJsxText(child)) {
          return sourceText.slice(child.getFullStart(), child.getEnd());
        }
        const replaced = transformJsxNode(child);
        return replaced !== null ? replaced : rewriteSlice(child);
      })
      .join("");
  }

  function hasMeaningfulJsxChildren(node: TsJsxElement | TsJsxSelfClosingElement): boolean {
    if (!ts.isJsxElement(node)) return false;
    return node.children.some((c) => !(ts.isJsxText(c) && c.getText(sf).trim() === ""));
  }

  /** Resolves body content from either JSX children or an explicit `children=` attribute; returns `null` if both are present. */
  function resolveElementBody(
    node: TsJsxElement | TsJsxSelfClosingElement,
    map: Map<string, AttrInfo>,
  ): string | null {
    const childrenAttr = map.get("children");
    const hasBody = hasMeaningfulJsxChildren(node);
    if (childrenAttr !== undefined && hasBody) return null;
    if (childrenAttr !== undefined) return childrenAttr.asChildText;
    return ts.isJsxElement(node) ? rewriteChildren(node.children) : "";
  }

  function isInsideNativeLabel(node: TsNode): boolean {
    let cur: TsNode | undefined = node.parent;
    while (cur && cur !== sf) {
      if (ts.isJsxElement(cur)) {
        const tag = cur.openingElement.tagName.getText(sf);
        if (tag === "label") return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  function transformModal(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    for (const a of order) {
      if (!KNOWN_MODAL_ATTRS.has(a.name)) return null;
    }
    const open = map.get("open");
    const title = map.get("title");
    if (!open || !title) return null;
    const childrenText = resolveElementBody(node, map);
    if (childrenText === null) return null;

    const headerless = map.get("headerless");
    const bare = map.get("bare");
    if (headerless !== undefined && headerless.staticBoolean === null) return null;
    if (bare !== undefined && bare.staticBoolean === null) return null;
    const isHeaderless = headerless?.staticBoolean === true;
    const isBare = bare?.staticBoolean === true;

    const dialogTag = usePrim("Dialog");
    const contentTag = usePrim("DialogContent");
    const keyAttr = map.get("key");
    const onClose = map.get("onClose");
    const dialogAttrs = [
      ...(keyAttr ? [keyAttr.rawAttr] : []),
      open.rawAttr,
      ...(onClose ? [onClose.rawAttr] : []),
    ].join(" ");

    const contentAttrs: string[] = [];
    if (isHeaderless) contentAttrs.push(`ariaLabel${title.attrRhs}`);
    for (const key of ["widthClass", "fullScreenOnPhone"]) {
      const a = map.get(key);
      if (a) contentAttrs.push(a.rawAttr);
    }

    let headerJsx = "";
    if (!isHeaderless) {
      const headerTag = usePrim("DialogHeader");
      const titleTag = usePrim("DialogTitle");
      const closeLabel = map.get("closeLabel");
      const titleInfo = map.get("titleInfo");
      const headerOpen = closeLabel ? `<${headerTag} ${closeLabel.rawAttr}>` : `<${headerTag}>`;
      const titleOpen = titleInfo ? `<${titleTag} info${titleInfo.attrRhs}>` : `<${titleTag}>`;
      headerJsx = `${headerOpen}${titleOpen}${title.asChildText}</${titleTag}></${headerTag}>`;
    }

    let bodyJsx = childrenText;
    if (!isBare) {
      const bodyTag = usePrim("DialogBody");
      bodyJsx = `<${bodyTag}>${childrenText}</${bodyTag}>`;
    }

    const footer = map.get("footer");
    let footerJsx = "";
    if (footer !== undefined) {
      const footerTag = usePrim("DialogFooter");
      if (footer.isStaticTruthy) {
        footerJsx = `<${footerTag}>${footer.asChildText}</${footerTag}>`;
      } else {
        const fv = freshTempVar("__ui_footer");
        footerJsx = `{(() => { const ${fv} = ${footer.exprText}; return ${fv} ? <${footerTag}>{${fv}}</${footerTag}> : null; })()}`;
      }
    }

    const contentOpen = contentAttrs.length
      ? `<${contentTag} ${contentAttrs.join(" ")}>`
      : `<${contentTag}>`;
    touchedJsx = true;
    const dialogJsx = `<${dialogTag} ${dialogAttrs}>${contentOpen}${headerJsx}${bodyJsx}${footerJsx}</${contentTag}></${dialogTag}>`;
    const unusedHeaderlessInfo = isHeaderless ? map.get("titleInfo") : undefined;
    if (unusedHeaderlessInfo && !unusedHeaderlessInfo.isPureRepeatable) {
      const expr = `(() => { void (${unusedHeaderlessInfo.exprText}); return (${dialogJsx}); })()`;
      return ts.isJsxElement(node.parent) ||
        ts.isJsxFragment(node.parent) ||
        ts.isJsxAttribute(node.parent)
        ? `{${expr}}`
        : expr;
    }
    return dialogJsx;
  }

  function transformConfirmModal(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    for (const a of order) {
      if (!KNOWN_CONFIRM_MODAL_ATTRS.has(a.name)) return null;
    }
    const open = map.get("open");
    const title = map.get("title");
    const confirmLabel = map.get("confirmLabel");
    const cancelLabel = map.get("cancelLabel");
    const onConfirm = map.get("onConfirm");
    if (!open || !title || !confirmLabel || !cancelLabel || !onConfirm) return null;

    const secondaryLabel = map.get("secondaryLabel");
    const onSecondary = map.get("onSecondary");
    if ((secondaryLabel !== undefined) !== (onSecondary !== undefined)) return null;

    const childrenText = resolveElementBody(node, map);
    if (childrenText === null) return null;

    const rootTag = usePrim("AlertDialog");
    const contentTag = usePrim("AlertDialogContent");
    const bodyTag = usePrim("AlertDialogBody");
    const footerTag = usePrim("AlertDialogFooter");
    const cancelTag = usePrim("AlertDialogCancel");
    const actionTag = usePrim("AlertDialogAction");

    const keyAttr = map.get("key");
    const onClose = map.get("onClose");
    const busy = map.get("busy");
    const confirmDisabled = map.get("confirmDisabled");
    const glyphAttr = map.get("glyph");

    // Check whether any multi-read or conditionally-evaluated prop is non-pure (e.g. a hook call
    // `busy={useBusy()}` or `confirmDisabled={useLocked()}` or `onClose={makeClose()}`).
    const needsIife = order.some((a) => a.name !== "key" && !a.isPureRepeatable);

    let resolvedGlyphAttr: string | null = null;
    if (glyphAttr) {
      const iconKey = resolveStaticIconKey(glyphAttr.rawInitializerNode);
      const iconComp = iconKey ? ICON_KEY_TO_COMPONENT[iconKey] : undefined;
      if (iconComp && surface.icons.has(iconComp) && surface.alertDialogAcceptsNodeGlyph) {
        const iconLocal = useIcon(iconComp);
        resolvedGlyphAttr = `glyph={<${iconLocal} />}`;
      } else if (iconKey && Object.hasOwn(ICON_KEY_TO_PATH, iconKey)) {
        resolvedGlyphAttr = `glyph=${JSON.stringify(ICON_KEY_TO_PATH[iconKey]!)}`;
      }
    }

    if (!needsIife) {
      const rootAttrs = [
        ...(keyAttr ? [keyAttr.rawAttr] : []),
        open.rawAttr,
        ...(onClose ? [onClose.rawAttr] : []),
      ].join(" ");

      const contentAttrList = [title.rawAttr];
      if (map.get("tone")) contentAttrList.push(map.get("tone")!.rawAttr);
      if (resolvedGlyphAttr) contentAttrList.push(resolvedGlyphAttr);
      else if (glyphAttr) contentAttrList.push(glyphAttr.rawAttr);
      if (map.get("widthClass")) contentAttrList.push(map.get("widthClass")!.rawAttr);

      const cancelAttrs = [
        ...(busy ? [`disabled${busy.attrRhs}`] : []),
        ...(onClose ? [`onClick${onClose.attrRhs}`] : []),
      ].join(" ");

      let secondaryJsx = "";
      if (secondaryLabel && onSecondary) {
        const btnTag = usePrim("Button");
        const secAttrs = [
          'size="sm"',
          `onClick${onSecondary.attrRhs}`,
          ...(busy ? [`disabled${busy.attrRhs}`] : []),
        ].join(" ");
        const btnEl = `<${btnTag} ${secAttrs}>${secondaryLabel.asChildText}</${btnTag}>`;
        secondaryJsx =
          secondaryLabel.isStaticDefined && onSecondary.isStaticDefined
            ? btnEl
            : `{(${secondaryLabel.exprText}) !== undefined && (${onSecondary.exprText}) !== undefined && ${btnEl}}`;
      }

      let actionDisabledAttr: string | null = null;
      if (busy && confirmDisabled) {
        actionDisabledAttr = `disabled={Boolean(${busy.exprText}) || Boolean(${confirmDisabled.exprText})}`;
      } else if (busy) {
        actionDisabledAttr = `disabled${busy.attrRhs}`;
      } else if (confirmDisabled) {
        actionDisabledAttr = `disabled${confirmDisabled.attrRhs}`;
      }
      const actionAttrs = [
        ...(actionDisabledAttr ? [actionDisabledAttr] : []),
        `onClick${onConfirm.attrRhs}`,
      ].join(" ");

      touchedJsx = true;
      return (
        `<${rootTag} ${rootAttrs}>` +
        `<${contentTag} ${contentAttrList.join(" ")}>` +
        `<${bodyTag}>${childrenText}</${bodyTag}>` +
        `<${footerTag}>` +
        `<${cancelTag}${cancelAttrs ? ` ${cancelAttrs}` : ""}>${cancelLabel.asChildText}</${cancelTag}>` +
        secondaryJsx +
        `<${actionTag} ${actionAttrs}>${confirmLabel.asChildText}</${actionTag}>` +
        `</${footerTag}>` +
        `</${contentTag}>` +
        `</${rootTag}>`
      );
    }

    // IIFE path: evaluate every attribute unconditionally ONCE in exact source order!
    const bindings: string[] = [];
    const varFor = new Map<string, string>();
    for (const a of order) {
      if (a.name === "key") continue;
      if (a.name === "glyph" && resolvedGlyphAttr !== null) continue;
      const v = freshTempVar(`__cm_${a.name}_`);
      varFor.set(a.name, v);
      bindings.push(`const ${v} = ${a.exprText};`);
    }
    const vOpen = varFor.get("open")!;
    const vTitle = varFor.get("title")!;
    const vOnClose = varFor.get("onClose");
    const vOnConfirm = varFor.get("onConfirm")!;
    const vConfirmLabel = varFor.get("confirmLabel")!;
    const vCancelLabel = varFor.get("cancelLabel")!;
    const vBusy = varFor.get("busy");
    const vConfirmDisabled = varFor.get("confirmDisabled");
    const vTone = varFor.get("tone");
    const vGlyph = varFor.get("glyph");
    const vWidthClass = varFor.get("widthClass");
    const vSecLabel = varFor.get("secondaryLabel");
    const vOnSec = varFor.get("onSecondary");
    const vChildren = varFor.get("children");

    const rootAttrs = [
      ...(keyAttr ? [keyAttr.rawAttr] : []),
      `open={${vOpen}}`,
      ...(vOnClose ? [`onClose={${vOnClose}}`] : []),
    ].join(" ");
    const contentAttrs = [
      `title={${vTitle}}`,
      ...(vTone ? [`tone={${vTone}}`] : []),
      ...(resolvedGlyphAttr ? [resolvedGlyphAttr] : vGlyph ? [`glyph={${vGlyph}}`] : []),
      ...(vWidthClass ? [`widthClass={${vWidthClass}}`] : []),
    ].join(" ");
    const cancelAttrs = [
      ...(vBusy ? [`disabled={${vBusy}}`] : []),
      ...(vOnClose ? [`onClick={${vOnClose}}`] : []),
    ].join(" ");
    let secJsx = "";
    if (vSecLabel && vOnSec) {
      const btnTag = usePrim("Button");
      secJsx = `{${vSecLabel} !== undefined && ${vOnSec} !== undefined && <${btnTag} size="sm" onClick={${vOnSec}}${vBusy ? ` disabled={${vBusy}}` : ""}>{${vSecLabel}}</${btnTag}>}`;
    }
    const actDisabled =
      vBusy && vConfirmDisabled
        ? `disabled={Boolean(${vBusy}) || Boolean(${vConfirmDisabled})}`
        : vBusy
          ? `disabled={${vBusy}}`
          : vConfirmDisabled
            ? `disabled={${vConfirmDisabled}}`
            : "";
    const actAttrs = [...(actDisabled ? [actDisabled] : []), `onClick={${vOnConfirm}}`].join(" ");
    const bodyInner = vChildren ? `{${vChildren}}` : childrenText;

    touchedJsx = true;
    const jsxExpr =
      `(() => { ${bindings.join(" ")} return (` +
      `<${rootTag} ${rootAttrs}>` +
      `<${contentTag} ${contentAttrs}>` +
      `<${bodyTag}>${bodyInner}</${bodyTag}>` +
      `<${footerTag}>` +
      `<${cancelTag}${cancelAttrs ? ` ${cancelAttrs}` : ""}>{${vCancelLabel}}</${cancelTag}>` +
      secJsx +
      `<${actionTag} ${actAttrs}>{${vConfirmLabel}}</${actionTag}>` +
      `</${footerTag}>` +
      `</${contentTag}>` +
      `</${rootTag}>` +
      `); })()`;
    return ts.isJsxElement(node.parent) ||
      ts.isJsxFragment(node.parent) ||
      ts.isJsxAttribute(node.parent)
      ? `{${jsxExpr}}`
      : jsxExpr;
  }

  function transformDropdown(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    for (const a of order) {
      if (!KNOWN_DROPDOWN_ATTRS.has(a.name)) return null;
    }
    const button = map.get("button");
    if (!button) return null;
    if (map.has("children") && hasMeaningfulJsxChildren(node)) return null;

    const rootTag = usePrim("DropdownMenu");
    const triggerTag = usePrim("DropdownMenuTrigger");
    const contentTag = usePrim("DropdownMenuContent");

    const rootAttrs: string[] = [];
    if (map.get("key")) rootAttrs.push(map.get("key")!.rawAttr);
    if (map.get("open")) rootAttrs.push(map.get("open")!.rawAttr);
    if (map.get("setOpen")) rootAttrs.push(`onOpenChange${map.get("setOpen")!.attrRhs}`);
    for (const k of [
      "className",
      "anchorRect",
      "anchorElement",
      "anchorOwner",
      "returnFocus",
      "onEscape",
      "focusOnOpen",
    ]) {
      if (map.get(k)) rootAttrs.push(map.get(k)!.rawAttr);
    }

    const contentAttrs: string[] = [];
    for (const k of ["menuClass", "menuStyle", "portal"]) {
      if (map.get(k)) contentAttrs.push(map.get(k)!.rawAttr);
    }

    const meaningful =
      !map.has("children") && ts.isJsxElement(node)
        ? node.children.filter((c) => !(ts.isJsxText(c) && c.getText(sf).trim() === ""))
        : [];

    let innerBody = "";
    let foldedMenu = false;
    if (
      meaningful.length === 1 &&
      (ts.isJsxElement(meaningful[0]!) || ts.isJsxSelfClosingElement(meaningful[0]!))
    ) {
      const childEl = meaningful[0]!;
      const childOpening = ts.isJsxElement(childEl) ? childEl.openingElement : childEl;
      if (resolveRootJsxTag(childOpening.tagName) === "Menu" && !childOpening.typeArguments) {
        const menuParsed = parseAttrs(childOpening.attributes.properties);
        const canFold =
          !menuParsed.hasSpread &&
          !menuParsed.hasUnsupportedAttr &&
          menuParsed.order.every((a) => FOLDABLE_MENU_ATTRS.has(a.name));
        if (canFold) {
          if (menuParsed.map.get("label")) contentAttrs.push(menuParsed.map.get("label")!.rawAttr);
          if (menuParsed.map.get("density"))
            contentAttrs.push(menuParsed.map.get("density")!.rawAttr);
          if (menuParsed.map.get("className")) {
            contentAttrs.push(`menuListClassName${menuParsed.map.get("className")!.attrRhs}`);
          }
          innerBody = ts.isJsxElement(childEl) ? rewriteChildren(childEl.children) : "";
          foldedMenu = true;
        }
      }
    }

    if (!foldedMenu) {
      contentAttrs.push("bare");
      innerBody = resolveElementBody(node, map) ?? "";
    }

    touchedJsx = true;
    const rootOpen = rootAttrs.length ? `<${rootTag} ${rootAttrs.join(" ")}>` : `<${rootTag}>`;
    const contentOpen = contentAttrs.length
      ? `<${contentTag} ${contentAttrs.join(" ")}>`
      : `<${contentTag}>`;
    return `${rootOpen}<${triggerTag}>${button.asChildText}</${triggerTag}>${contentOpen}${innerBody}</${contentTag}></${rootTag}>`;
  }

  function transformMenuItem(
    node: TsJsxElement | TsJsxSelfClosingElement,
    isRadio: boolean,
  ): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    if (map.has("children") && hasMeaningfulJsxChildren(node)) return null;

    const targetTag = usePrim(isRadio ? "DropdownMenuRadioItem" : "DropdownMenuItem");
    const label = map.get("label");
    const danger = isRadio ? undefined : map.get("danger");
    if (danger && !danger.isPureRepeatable && map.has("glyph")) return null;

    const nextAttrs: string[] = [];
    for (const info of order) {
      if (info.name === "label" || info.name === "children") continue;
      if (!isRadio && info.name === "danger") {
        if (info.staticBoolean === true) nextAttrs.push('variant="destructive"');
        else nextAttrs.push(info.rawAttr);
        continue;
      }
      if (info.name === "glyph") {
        const iconKey = resolveStaticIconKey(info.rawInitializerNode);
        const iconComp = iconKey ? ICON_KEY_TO_COMPONENT[iconKey] : undefined;
        if (iconComp && surface.icons.has(iconComp)) {
          const iconLocal = useIcon(iconComp);
          const iconProps: string[] = [];
          if (surface.iconAcceptsDecor) iconProps.push('decor="menu"');
          if (!danger || danger.staticBoolean === false) {
            iconProps.push('className="text-fg-subtle"');
          } else if (danger.staticBoolean !== true) {
            iconProps.push(`className={(${danger.exprText}) ? "" : "text-fg-subtle"}`);
          }
          nextAttrs.push(
            `icon={<${iconLocal}${iconProps.length ? ` ${iconProps.join(" ")}` : ""} />}`,
          );
          continue;
        }
      }
      nextAttrs.push(info.rawAttr);
    }

    const explicitChildren = resolveElementBody(node, map) ?? "";
    const body = label ? label.asChildText : explicitChildren;
    touchedJsx = true;
    const attrStr = nextAttrs.length ? ` ${nextAttrs.join(" ")}` : "";
    return body ? `<${targetTag}${attrStr}>${body}</${targetTag}>` : `<${targetTag}${attrStr} />`;
  }

  function transformNotice(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    const bodyContent = resolveElementBody(node, map);
    if (bodyContent === null) return null;

    const alertTag = usePrim("Alert");
    const title = map.get("title");
    const nextAttrs: string[] = [];
    for (const info of order) {
      if (info.name === "title" || info.name === "children") continue;
      if (info.name === "glyph") {
        const iconKey = resolveStaticIconKey(info.rawInitializerNode);
        const iconComp = iconKey ? ICON_KEY_TO_COMPONENT[iconKey] : undefined;
        if (iconComp && surface.icons.has(iconComp)) {
          const iconLocal = useIcon(iconComp);
          nextAttrs.push(`glyph={<${iconLocal} />}`);
          continue;
        }
      }
      nextAttrs.push(info.rawAttr);
    }

    let inner = "";
    if (title !== undefined) {
      if (title.isStaticDefined) {
        const titleTag = usePrim("AlertTitle");
        inner += `<${titleTag}>${title.asChildText}</${titleTag}>`;
      } else {
        const titleTag = usePrim("AlertTitle");
        const tv = freshTempVar("__ui_ntitle");
        inner += `{(() => { const ${tv} = ${title.exprText}; return ${tv} !== undefined ? <${titleTag}>{${tv}}</${titleTag}> : null; })()}`;
      }
    }
    if (bodyContent.trim() !== "") {
      const descTag = usePrim("AlertDescription");
      inner += `<${descTag}>${bodyContent}</${descTag}>`;
    }
    touchedJsx = true;
    const attrStr = nextAttrs.length ? ` ${nextAttrs.join(" ")}` : "";
    return `<${alertTag}${attrStr}>${inner}</${alertTag}>`;
  }

  function transformCardHeader(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    const title = map.get("title");
    if (!title) return null;
    if (hasMeaningfulJsxChildren(node)) return null;
    for (const a of order) {
      if (!KNOWN_CARD_HEADER_ATTRS.has(a.name)) return null;
    }

    const headerTag = usePrim("CardHeader");
    const titleTag = usePrim("CardTitle");
    const keyAttr = map.get("key");
    const className = map.get("className");
    const level = map.get("level");
    const info = map.get("info");
    const description = map.get("description");
    const actions = map.get("actions");

    const outerAttrs = [
      ...(keyAttr ? [keyAttr.rawAttr] : []),
      ...(className ? [className.rawAttr] : []),
    ].join(" ");
    const titleAttrs = [...(level ? [level.rawAttr] : []), ...(info ? [info.rawAttr] : [])].join(
      " ",
    );
    let inner = `<${titleTag}${titleAttrs ? ` ${titleAttrs}` : ""}>${title.asChildText}</${titleTag}>`;

    if (description !== undefined) {
      const descTag = usePrim("CardDescription");
      if (description.isStaticDefined) {
        inner += `<${descTag}>${description.asChildText}</${descTag}>`;
      } else {
        const dv = freshTempVar("__ui_cdesc");
        inner += `{(() => { const ${dv} = ${description.exprText}; return ${dv} !== undefined ? <${descTag}>{${dv}}</${descTag}> : null; })()}`;
      }
    }
    if (actions !== undefined) {
      const actionTag = usePrim("CardAction");
      if (actions.isStaticDefined) {
        inner += `<${actionTag}>${actions.asChildText}</${actionTag}>`;
      } else {
        const av = freshTempVar("__ui_cact");
        inner += `{(() => { const ${av} = ${actions.exprText}; return ${av} !== undefined ? <${actionTag}>{${av}}</${actionTag}> : null; })()}`;
      }
    }
    touchedJsx = true;
    return `<${headerTag}${outerAttrs ? ` ${outerAttrs}` : ""}>${inner}</${headerTag}>`;
  }

  function transformTabs(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    const itemsAttr = map.get("items");
    const active = map.get("active");
    const onChange = map.get("onChange");
    if (!itemsAttr || !active || !onChange || !itemsAttr.rawInitializerNode) return null;
    if (hasMeaningfulJsxChildren(node)) return null;
    for (const a of order) {
      if (!KNOWN_TABS_ATTRS.has(a.name)) return null;
    }
    if (!ts.isArrayLiteralExpression(itemsAttr.rawInitializerNode)) return null;

    const triggerTag = usePrim("TabsTrigger");
    const triggers: string[] = [];
    const literalKeys: string[] = [];
    let allKeysLiteral = true;

    for (const el of itemsAttr.rawInitializerNode.elements) {
      if (!ts.isObjectLiteralExpression(el)) return null;
      let keyAttr: string | null = null;
      let reactKeyAttr: string | null = null;
      let computedKeyExpr: string | null = null;
      let labelChild: string | null = null;
      const extra: string[] = [];
      for (const p of el.properties) {
        if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name)) return null;
        const propName = p.name.text;
        if (propName === "key") {
          if (ts.isStringLiteralLike(p.initializer)) {
            const rhs = stringToJsxAttrRhs(p.initializer.text);
            reactKeyAttr = `key${rhs}`;
            keyAttr = `value${rhs}`;
            literalKeys.push(JSON.stringify(p.initializer.text));
          } else {
            allKeysLiteral = false;
            const valText = rewriteSlice(p.initializer);
            if (isPureConstantExpr(ts, p.initializer)) {
              reactKeyAttr = `key={${valText}}`;
              keyAttr = `value={${valText}}`;
            } else {
              // Always capture non-constant keys (including identifiers) once before `label` runs!
              computedKeyExpr = valText;
              reactKeyAttr = "";
              keyAttr = "";
            }
          }
        } else if (propName === "label") {
          if (ts.isStringLiteralLike(p.initializer)) {
            labelChild = stringToJsxChild(p.initializer.text);
          } else {
            labelChild = `{${rewriteSlice(p.initializer)}}`;
          }
        } else if (propName === "badge" || propName === "disabled") {
          if (ts.isStringLiteralLike(p.initializer)) {
            extra.push(`${propName}${stringToJsxAttrRhs(p.initializer.text)}`);
          } else {
            extra.push(`${propName}={${rewriteSlice(p.initializer)}}`);
          }
        } else {
          return null;
        }
      }
      if (keyAttr === null || reactKeyAttr === null || labelChild === null) return null;
      if (computedKeyExpr !== null) {
        const kv = freshTempVar("__ui_tabk");
        const attrPart = [`key={${kv}}`, `value={${kv}}`, ...extra].join(" ");
        triggers.push(
          `{(() => { const ${kv} = ${computedKeyExpr}; return <${triggerTag} ${attrPart}>${labelChild}</${triggerTag}>; })()}`,
        );
      } else {
        triggers.push(
          `<${triggerTag} ${[reactKeyAttr, keyAttr, ...extra].join(" ")}>${labelChild}</${triggerTag}>`,
        );
      }
    }

    const tabsTag = usePrim("Tabs");
    const listTag = usePrim("TabsList");
    const outerKey = map.get("key");
    const className = map.get("className");

    let unionType: string | null = null;
    if (opening.typeArguments && opening.typeArguments.length > 0) {
      unionType = opening.typeArguments[0] ? rewriteSlice(opening.typeArguments[0]) : null;
    } else if (allKeysLiteral && literalKeys.length > 0) {
      unionType = [...new Set(literalKeys)].join(" | ");
    }

    // Bridge `onChange: (key: K) => void` onto 0-type-arg `<Tabs onValueChange={(v: string) => void}>`:
    // `((fn: (k: Union) => unknown) => (v: string) => { fn(v as Union); })(onChange)` contextually
    // types inline `(k) => ...` as `Union`, accepts 0-arg `() => refresh()`, accepts named
    // `(k: Union) => void` handlers, and still rejects incompatible callback types (`(n: number) => void`)!
    let onValueChangeAttr = `onValueChange${onChange.attrRhs}`;
    if (unionType !== null) {
      const fnVar = freshTempVar("__ui_tabfn");
      const kVar = freshTempVar("__ui_tabarg");
      const nv = freshTempVar("__ui_tabv");
      onValueChangeAttr = `onValueChange={((${fnVar}: (${kVar}: ${unionType}) => unknown) => (${nv}: string) => { ${fnVar}(${nv} as ${unionType}); })(${onChange.exprText})}`;
    }

    const rootAttrs = [
      ...(outerKey ? [outerKey.rawAttr] : []),
      `value${active.attrRhs}`,
      onValueChangeAttr,
    ].join(" ");

    touchedJsx = true;
    return (
      `<${tabsTag} ${rootAttrs}>` +
      `<${listTag}${className ? ` ${className.rawAttr}` : ""}>${triggers.join("")}</${listTag}>` +
      `</${tabsTag}>`
    );
  }

  function transformGlyphIcon(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    if (opening.typeArguments) return null;
    const { hasSpread, hasUnsupportedAttr, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread || hasUnsupportedAttr) return null;
    const dAttr = map.get("d");
    if (!dAttr) return null;

    const staticKey = resolveStaticIconKey(dAttr.rawInitializerNode);
    const namedComp = staticKey ? ICON_KEY_TO_COMPONENT[staticKey] : undefined;
    if (namedComp && surface.icons.has(namedComp)) {
      const iconLocal = useIcon(namedComp);
      const rest = order.filter((a) => a.name !== "d").map((a) => a.rawAttr);
      touchedJsx = true;
      return `<${iconLocal}${rest.length ? ` ${rest.join(" ")}` : ""} />`;
    }

    if (surface.icons.has("IconGlyph")) {
      const glyphLocal = useIcon("IconGlyph");
      const allAttrs = order.map((a) => a.rawAttr);
      touchedJsx = true;
      return `<${glyphLocal} ${allAttrs.join(" ")} />`;
    }
    return null;
  }

  /** Renames only the JSX opening/closing tag names in-place so attributes, whitespace, and inline comments survive verbatim. */
  function renameSimpleTag(
    node: TsJsxElement | TsJsxSelfClosingElement,
    importedTarget: string,
  ): string {
    // If `<FieldLabel>` without `htmlFor` sits inside a native `<label>` ancestor, keep `<span>` semantics
    // so we never introduce invalid nested `<label><label>` HTML!
    if (importedTarget === "Label") {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const parsed = parseAttrs(opening.attributes.properties);
      if (!parsed.hasSpread && !parsed.map.has("htmlFor") && isInsideNativeLabel(node)) {
        const clsAttr = parsed.map.get("className");
        const baseCls = "block text-xs font-medium text-fg";
        const mergedCls = clsAttr?.isStringLiteral
          ? `className=${JSON.stringify(`${baseCls} ${JSON.parse(clsAttr.exprText)}`.trim())}`
          : clsAttr
            ? `className={\`${baseCls} \${${clsAttr.exprText} ?? ""}\`}`
            : `className="${baseCls}"`;
        const otherAttrs = parsed.order
          .filter((a) => a.name !== "className" && a.name !== "required" && a.name !== "children")
          .map((a) => a.rawAttr);
        const body = resolveElementBody(node, parsed.map) ?? "";
        const reqAttr = parsed.map.get("required");
        const reqSuffix =
          reqAttr?.staticBoolean === true
            ? '<span aria-hidden className="ml-0.5 text-tone-danger-fg">*</span>'
            : reqAttr && reqAttr.staticBoolean === null
              ? `{(${reqAttr.exprText}) ? <span aria-hidden className="ml-0.5 text-tone-danger-fg">*</span> : null}`
              : "";
        touchedJsx = true;
        return `<span ${[mergedCls, ...otherAttrs].join(" ")}>${body}${reqSuffix}</span>`;
      }
    }

    return renameSimpleTagTo(node, usePrim(importedTarget));
  }

  function renameSimpleTagTo(
    node: TsJsxElement | TsJsxSelfClosingElement,
    targetTag: string,
  ): string {
    touchedJsx = true;
    if (ts.isJsxSelfClosingElement(node)) {
      const openName = node.tagName;
      const afterName = rewriteSliceFromAttributes(
        node.attributes,
        openName.getEnd(),
        node.getEnd(),
      );
      return `<${targetTag}${afterName}`;
    }
    const openEl = node.openingElement;
    const closeEl = node.closingElement;
    const openRest = rewriteSliceFromAttributes(
      openEl.attributes,
      openEl.tagName.getEnd(),
      openEl.getEnd(),
    );
    const children = rewriteChildren(node.children);
    const closePrefix = sourceText.slice(closeEl.getFullStart(), closeEl.tagName.getStart(sf));
    const closeSuffix = sourceText.slice(closeEl.tagName.getEnd(), closeEl.getEnd());
    return `<${targetTag}${openRest}${children}${closePrefix}${targetTag}${closeSuffix}`;
  }

  function rewriteSliceFromAttributes(
    attrsNode: import("typescript").JsxAttributes,
    fromPos: number,
    toPos: number,
  ): string {
    const patches: { start: number; end: number; text: string }[] = [];
    const visit = (parent: TsNode) => {
      ts.forEachChild(parent, (child) => {
        const replaced = transformJsxNode(child) ?? transformNonJsxNode(child);
        if (replaced !== null) {
          patches.push({ start: child.getStart(sf), end: child.getEnd(), text: replaced });
        } else {
          visit(child);
        }
      });
    };
    visit(attrsNode);
    let out = sourceText.slice(fromPos, toPos);
    patches.sort((a, b) => b.start - a.start);
    for (const p of patches) {
      out = out.slice(0, p.start - fromPos) + p.text + out.slice(p.end - fromPos);
    }
    return out;
  }

  function transformJsxNode(node: TsNode): string | null {
    if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return null;
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const importedTag = resolveRootJsxTag(opening.tagName);
    if (importedTag === null) return null;

    switch (importedTag) {
      case "Modal":
        return transformModal(node);
      case "ConfirmModal":
        return transformConfirmModal(node);
      case "Dropdown":
        return transformDropdown(node);
      case "Menu":
        return renameSimpleTag(node, "DropdownMenuList");
      case "MenuItem":
        return transformMenuItem(node, false);
      case "MenuRadioItem":
        return transformMenuItem(node, true);
      case "MenuSeparator":
        return renameSimpleTag(node, "DropdownMenuSeparator");
      case "MenuLabel":
        return renameSimpleTag(node, "DropdownMenuLabel");
      case "Notice":
        return transformNotice(node);
      case "NoticeStrip":
        return renameSimpleTag(node, "AlertStrip");
      case "FieldLabel":
        return renameSimpleTag(node, "Label");
      case "CardHeader":
        return transformCardHeader(node);
      case "Tabs":
        return transformTabs(node);
      case "GlyphIcon":
        return transformGlyphIcon(node);
      case "TableHead":
        return surface.primitives.has("TableHeader") ? renameSimpleTag(node, "TableHeader") : null;
      default:
        // Rewrite `<UI.Card>`, `<UI.Button>`, `<UI.PlusGlyphIcon>`, etc. for namespace imports
        if (
          ts.isPropertyAccessExpression(opening.tagName) &&
          !PROTECTED_ROOT_EXPORTS.has(importedTag)
        ) {
          if (surface.primitives.has(importedTag)) return renameSimpleTag(node, importedTag);
          if (surface.icons.has(importedTag)) {
            return renameSimpleTagTo(node, useIcon(importedTag));
          }
        }
        return null;
    }
  }

  // Rewrite non-import/re-export statements (JSX + expressions)
  const bodyPatches: { start: number; end: number; text: string }[] = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) continue;
    if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier !== undefined) continue;
    const replaced = rewriteSlice(stmt);
    const orig = sourceText.slice(stmt.getStart(sf), stmt.getEnd());
    if (replaced !== orig) {
      bodyPatches.push({ start: stmt.getStart(sf), end: stmt.getEnd(), text: replaced });
    }
  }

  let bodyPreview = sourceText;
  for (const p of [...bodyPatches].sort((a, b) => b.start - a.start)) {
    bodyPreview = bodyPreview.slice(0, p.start) + p.text + bodyPreview.slice(p.end);
  }
  const previewSf = ts.createSourceFile(
    fileName,
    bodyPreview,
    ts.ScriptTarget.Latest,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const previewTopDeclared = new Set<string>();
  collectStatementsDeclaredNames(ts, previewSf.statements, previewTopDeclared, true);
  for (const local of barrelImportedLocals.keys()) previewTopDeclared.delete(local);
  const referencedInBody = collectTopLevelBodyIdentifiers(ts, previewSf, previewTopDeclared);
  const isReferencedInBody = (ident: string): boolean => referencedInBody.has(ident);

  interface SpecEntry {
    imported: string;
    local: string;
    typeOnly: boolean;
  }

  const rootSpecs = new Map<string, SpecEntry>();
  const primSpecs = new Map<string, SpecEntry>();
  const iconSpecs = new Map<string, SpecEntry>();
  const syntheticTypeLines: string[] = [];
  const neededReactTypes = new Set<string>();
  const existingReactLocals = new Set<string>();
  const targetImportNodes: import("typescript").ImportDeclaration[] = [];
  let keepRootNamespaceStmt: import("typescript").ImportDeclaration | null = null;
  let hasRootOrBarrelChange = false;
  let movedImport = false;

  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier) &&
      stmt.moduleSpecifier.text === "react" &&
      stmt.importClause?.namedBindings &&
      ts.isNamedImports(stmt.importClause.namedBindings)
    ) {
      for (const el of stmt.importClause.namedBindings.elements) {
        existingReactLocals.add(el.name.text);
      }
    }
  }

  const putSpec = (map: Map<string, SpecEntry>, entry: SpecEntry) => {
    const key = `${entry.imported}:${entry.local}`;
    const prev = map.get(key);
    if (!prev) map.set(key, entry);
    else if (!entry.typeOnly && prev.typeOnly) map.set(key, { ...prev, typeOnly: false });
  };

  function routeRootSymbol(imported: string, local: string, typeOnly: boolean): void {
    if (PROTECTED_ROOT_EXPORTS.has(imported)) {
      if (isReferencedInBody(local)) putSpec(rootSpecs, { imported, local, typeOnly });
      else movedImport = true;
      return;
    }
    const renamed = IMPORT_RENAMES[imported];
    if (renamed) {
      const destSet = renamed.target === "primitives" ? surface.primitives : surface.icons;
      if (destSet.has(renamed.name)) {
        movedImport = true;
        if (isReferencedInBody(local)) {
          const dest = renamed.target === "primitives" ? primSpecs : iconSpecs;
          putSpec(dest, { imported: renamed.name, local, typeOnly });
        }
        return;
      }
    }
    if (Object.hasOwn(LEGACY_SYNTHETIC_TYPES, imported) && !LEGACY_VALUE_IMPORTS.has(imported)) {
      movedImport = true;
      if (isReferencedInBody(local)) {
        const def = LEGACY_SYNTHETIC_TYPES[imported]!;
        for (const rt of def.reactTypes) {
          if (!existingReactLocals.has(rt) && !topLevelNonUiDeclared.has(rt))
            neededReactTypes.add(rt);
        }
        syntheticTypeLines.push(`type ${local} = ${def.body};`);
      }
      return;
    }
    if (LEGACY_REMOVED_IMPORTS.has(imported)) {
      movedImport = true;
      if (isReferencedInBody(local)) {
        putSpec(rootSpecs, { imported, local, typeOnly });
      }
      return;
    }
    if (imported === "ICONS") {
      movedImport = true;
      if (isReferencedInBody(local)) {
        // Dynamic indexing `ICONS[name]`: synthesize a self-contained `const` table so `ICONS` is retired cleanly.
        syntheticTypeLines.push(
          `const ${local}: Readonly<Record<string, string>> = ${JSON.stringify(ICON_KEY_TO_PATH)};`,
        );
      }
      return;
    }
    if (surface.primitives.has(imported)) {
      movedImport = true;
      if (isReferencedInBody(local)) {
        putSpec(primSpecs, { imported, local, typeOnly });
      }
      return;
    }
    if (surface.icons.has(imported)) {
      movedImport = true;
      if (isReferencedInBody(local)) {
        putSpec(iconSpecs, { imported, local, typeOnly });
      }
      return;
    }
    putSpec(rootSpecs, { imported, local, typeOnly });
  }

  // Handle `@prismshadow/penguin-ui*` imports, namespace imports, and relative barrel imports
  const extraImportPatches: { start: number; end: number; text: string }[] = [];

  for (const stmt of sf.statements) {
    if (
      ts.isExportDeclaration(stmt) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      if (
        stmt.moduleSpecifier.text === ROOT_SPEC &&
        stmt.exportClause &&
        ts.isNamedExports(stmt.exportClause)
      ) {
        hasRootOrBarrelChange = true;
        const expRoot: string[] = [];
        const expPrim: string[] = [];
        const expIcon: string[] = [];
        const expTypeOnly = stmt.isTypeOnly;
        for (const el of stmt.exportClause.elements) {
          const origName = (el.propertyName ?? el.name).text;
          const outName = el.name.text;
          const itemType = expTypeOnly || el.isTypeOnly;
          const fmt = (src: string) =>
            `${itemType && !expTypeOnly ? "type " : ""}${src === outName ? outName : `${src} as ${outName}`}`;
          if (PROTECTED_ROOT_EXPORTS.has(origName)) {
            expRoot.push(fmt(origName));
          } else if (
            IMPORT_RENAMES[origName] &&
            surface.primitives.has(IMPORT_RENAMES[origName]!.name)
          ) {
            movedImport = true;
            expPrim.push(fmt(IMPORT_RENAMES[origName]!.name));
          } else if (surface.primitives.has(origName)) {
            movedImport = true;
            expPrim.push(fmt(origName));
          } else if (surface.icons.has(origName)) {
            movedImport = true;
            expIcon.push(fmt(origName));
          } else if (LEGACY_REMOVED_IMPORTS.has(origName) || origName === "ICONS") {
            movedImport = true;
            // Drop retired legacy barrel re-export once consumers migrate
          } else {
            expRoot.push(fmt(origName));
          }
        }
        const prefix = expTypeOnly ? "export type" : "export";
        const lines: string[] = [];
        if (expRoot.length) lines.push(`${prefix} { ${expRoot.join(", ")} } from "${ROOT_SPEC}";`);
        if (expPrim.length)
          lines.push(`${prefix} { ${expPrim.join(", ")} } from "${PRIMITIVES_SPEC}";`);
        if (expIcon.length) lines.push(`${prefix} { ${expIcon.join(", ")} } from "${ICONS_SPEC}";`);
        let end = stmt.getEnd();
        if (lines.length === 0) {
          if (sourceText[end] === "\r") end++;
          if (sourceText[end] === "\n") end++;
        }
        extraImportPatches.push({ start: stmt.getStart(sf), end, text: lines.join("\n") });
      }
      continue;
    }

    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    const clause = stmt.importClause;
    if (!clause) continue;

    if (mod === ROOT_SPEC && clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
      hasRootOrBarrelChange = true;
      const nsName = clause.namedBindings.name.text;
      if (isReferencedInBody(nsName)) {
        keepRootNamespaceStmt = stmt;
      } else {
        movedImport = true;
        targetImportNodes.push(stmt);
      }
      continue;
    }

    if (mod === ROOT_SPEC || mod === PRIMITIVES_SPEC || mod === ICONS_SPEC) {
      if (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings))
        continue;
      targetImportNodes.push(stmt);
      const clauseTypeOnly = clause.isTypeOnly;
      for (const el of clause.namedBindings.elements) {
        const imported = (el.propertyName ?? el.name).text;
        const local = el.name.text;
        const typeOnly = clauseTypeOnly || el.isTypeOnly;
        if (mod === PRIMITIVES_SPEC) {
          putSpec(primSpecs, { imported, local, typeOnly });
        } else if (mod === ICONS_SPEC) {
          putSpec(iconSpecs, { imported, local, typeOnly });
        } else {
          hasRootOrBarrelChange = true;
          routeRootSymbol(imported, local, typeOnly);
        }
      }
      continue;
    }

    // Rewrite relative `./kit.js` imports when they pull legacy UI symbols from a local barrel
    if (hasBarrelMap && clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      const targetStem = resolveRelativeUiSpec(fileName, mod);
      if (targetStem !== null && ctx.localBarrelExports) {
        const keptBarrelElements: string[] = [];
        let keptAnyValueElement = Boolean(clause.name);
        let hadAnyValueElement = Boolean(clause.name);
        let changedThisBarrelImport = false;
        const clauseTypeOnly = clause.isTypeOnly;
        for (const el of clause.namedBindings.elements) {
          const imported = (el.propertyName ?? el.name).text;
          const local = el.name.text;
          const typeOnly = clauseTypeOnly || el.isTypeOnly;
          if (!typeOnly) hadAnyValueElement = true;
          const rootSym = ctx.localBarrelExports.get(`${targetStem}:${imported}`);
          if (
            rootSym !== undefined &&
            (LEGACY_REMOVED_IMPORTS.has(rootSym) || rootSym === "ICONS")
          ) {
            hasRootOrBarrelChange = true;
            changedThisBarrelImport = true;
            movedImport = true;
            if (
              (Object.hasOwn(LEGACY_SYNTHETIC_TYPES, rootSym) &&
                !LEGACY_VALUE_IMPORTS.has(rootSym)) ||
              rootSym === "ICONS"
            ) {
              routeRootSymbol(rootSym, local, typeOnly);
            } else if (isReferencedInBody(local)) {
              keptBarrelElements.push(el.getText(sf));
              if (!typeOnly) keptAnyValueElement = true;
            }
          } else {
            keptBarrelElements.push(el.getText(sf));
            if (!typeOnly) keptAnyValueElement = true;
          }
        }
        if (changedThisBarrelImport) {
          const rawSpec = stmt.moduleSpecifier.getText(sf);
          if (keptBarrelElements.length === 0 && !clause.name) {
            if (clauseTypeOnly || !hadAnyValueElement) {
              let end = stmt.getEnd();
              if (sourceText[end] === "\r") end++;
              if (sourceText[end] === "\n") end++;
              extraImportPatches.push({ start: stmt.getStart(sf), end, text: "" });
            } else {
              // Preserve side-effect evaluation of the local barrel module in ESM!
              extraImportPatches.push({
                start: stmt.getStart(sf),
                end: stmt.getEnd(),
                text: `import ${rawSpec};`,
              });
            }
          } else {
            const defaultPart = clause.name
              ? `${clause.name.text}${keptBarrelElements.length ? ", " : ""}`
              : "";
            const namedPart = keptBarrelElements.length
              ? `{ ${keptBarrelElements.join(", ")} }`
              : "";
            const nextStmt = `import ${clauseTypeOnly ? "type " : ""}${defaultPart}${namedPart} from ${rawSpec};`;
            // If all remaining specifiers are `type ...`, TypeScript erases `nextStmt` at emit time,
            // so prepend `import "./kit.js";` whenever the original statement carried value imports!
            const finalText =
              !clauseTypeOnly && hadAnyValueElement && !keptAnyValueElement
                ? `import ${rawSpec};\n${nextStmt}`
                : nextStmt;
            extraImportPatches.push({
              start: stmt.getStart(sf),
              end: stmt.getEnd(),
              text: finalText,
            });
          }
        }
      }
    }
  }

  if (!hasRootOrBarrelChange && !touchedJsx) return null;
  if (!touchedJsx && !movedImport) return null;

  for (const [imported, local] of addedPrimitives) {
    putSpec(primSpecs, { imported, local, typeOnly: false });
  }
  for (const [imported, local] of addedIcons) {
    putSpec(iconSpecs, { imported, local, typeOnly: false });
  }
  for (const [imported, local] of addedTypePrimitives) {
    putSpec(primSpecs, { imported, local, typeOnly: true });
  }
  for (const [imported, local] of addedTypeIcons) {
    putSpec(iconSpecs, { imported, local, typeOnly: true });
  }
  for (const [alias, def] of inlineSyntheticTypes) {
    for (const rt of def.reactTypes) {
      if (!existingReactLocals.has(rt) && !topLevelNonUiDeclared.has(rt)) neededReactTypes.add(rt);
    }
    syntheticTypeLines.push(`type ${alias} = ${def.body};`);
  }

  const formatImportLine = (mod: string, map: Map<string, SpecEntry>): string | null => {
    if (map.size === 0) return null;
    const entries = [...map.values()].sort((a, b) => a.local.localeCompare(b.local));
    const allTypes = entries.every((e) => e.typeOnly);
    const items = entries.map((e) => {
      const core = e.imported === e.local ? e.local : `${e.imported} as ${e.local}`;
      return !allTypes && e.typeOnly ? `type ${core}` : core;
    });
    return `import ${allTypes ? "type " : ""}{ ${items.join(", ")} } from "${mod}";`;
  };

  const reactTypeLine =
    neededReactTypes.size > 0
      ? `import type { ${[...neededReactTypes].sort().join(", ")} } from "react";`
      : null;

  const emittedImports = [
    reactTypeLine,
    formatImportLine(ROOT_SPEC, rootSpecs),
    formatImportLine(PRIMITIVES_SPEC, primSpecs),
    formatImportLine(ICONS_SPEC, iconSpecs),
    ...syntheticTypeLines,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const allPatches = [...bodyPatches, ...extraImportPatches];
  if (targetImportNodes.length > 0) {
    const first = targetImportNodes[0]!;
    if (emittedImports !== "") {
      allPatches.push({ start: first.getStart(sf), end: first.getEnd(), text: emittedImports });
    } else {
      let end = first.getEnd();
      if (sourceText[end] === "\r") end++;
      if (sourceText[end] === "\n") end++;
      allPatches.push({ start: first.getStart(sf), end, text: "" });
    }
    for (let i = 1; i < targetImportNodes.length; i++) {
      const extra = targetImportNodes[i]!;
      let end = extra.getEnd();
      if (sourceText[end] === "\r") end++;
      if (sourceText[end] === "\n") end++;
      allPatches.push({ start: extra.getStart(sf), end, text: "" });
    }
  } else if (emittedImports !== "") {
    const insertAt = keepRootNamespaceStmt ? keepRootNamespaceStmt.getEnd() : 0;
    const prefix = keepRootNamespaceStmt ? "\n" : "";
    const suffix = keepRootNamespaceStmt ? "" : "\n";
    allPatches.push({
      start: insertAt,
      end: insertAt,
      text: `${prefix}${emittedImports}${suffix}`,
    });
  }

  allPatches.sort((a, b) => b.start - a.start);
  let result = sourceText;
  for (const p of allPatches) {
    result = result.slice(0, p.start) + p.text + result.slice(p.end);
  }

  return result === sourceText ? null : result;
}

/** Collects `export { ... } from "@prismshadow/penguin-ui"` barrel re-exports across `ui/` files. */
function buildLocalBarrelMap(
  ts: TypeScript,
  sourcesByRel: ReadonlyMap<string, string>,
): Map<string, string> {
  const barrelMap = new Map<string, string>();
  for (const [rel, raw] of sourcesByRel) {
    if (!raw.includes(ROOT_SPEC)) continue;
    const sf = ts.createSourceFile(
      rel,
      raw,
      ts.ScriptTarget.Latest,
      true,
      rel.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const stem = stripSourceExt(rel);
    for (const stmt of sf.statements) {
      if (
        ts.isExportDeclaration(stmt) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        stmt.moduleSpecifier.text === ROOT_SPEC &&
        stmt.exportClause &&
        ts.isNamedExports(stmt.exportClause)
      ) {
        for (const el of stmt.exportClause.elements) {
          const orig = (el.propertyName ?? el.name).text;
          const out = el.name.text;
          barrelMap.set(`${stem}:${out}`, orig);
        }
      }
    }
  }
  return barrelMap;
}

export interface MigrateWorkbenchUiOptions {
  /**
   * Required history recorder invoked with the full original source tree once pre-flight
   * compilation has passed, immediately before publishing the migrated `ui/*` files. If
   * `beforeWrite` rejects, publication aborts and on-disk files remain untouched.
   */
  beforeWrite: (originalFiles: RepoSourceFile[]) => Promise<void>;
  log?: (line: string) => void;
}

export interface MigratedWorkbenchUi {
  folder: WorkbenchFolder;
  changedFiles: string[];
}

const JOURNAL_DIR = `.migrate-ui-journal${TMP_SUFFIX}`;

interface PublishJournalEntry {
  index: number;
  rel: string;
  mode: number;
  origIno: number;
  origMtimeMs: number;
  origSize: number;
  incomingIno: number;
  incomingSha256: string;
}

interface PublishJournal {
  expectedPostRevision: string;
  entries: PublishJournalEntry[];
}

function sha256Hex(buf: Uint8Array): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Validates that a journal entry's relative path stays strictly inside `<dir>/ui/*.ts(x)` without
 * `..`, absolute prefixes, or symlink parent escapes.
 */
function resolveSafeJournalTarget(dir: string, rel: unknown): string | null {
  if (typeof rel !== "string" || path.isAbsolute(rel) || rel.includes("\\")) return null;
  const parts = rel.split("/");
  if (parts.length < 2 || parts[0] !== UI_DIR) return null;
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  if (!SOURCE.test(rel) || DECLARATION.test(rel)) return null;
  const rootReal = fsSync.realpathSync.native(dir);
  const target = path.resolve(rootReal, rel);
  if (!target.startsWith(`${rootReal}${path.sep}`)) return null;
  // Walk existing parent directories to refuse symlink escapes inside `ui/`.
  let cursor = rootReal;
  for (const seg of parts.slice(0, -1)) {
    cursor = path.join(cursor, seg);
    const st = fsSync.lstatSync(cursor, { throwIfNoEntry: false });
    if (st !== undefined && st.isSymbolicLink()) return null;
  }
  return target;
}

/**
 * Restores `origCopy` onto `target` synchronously iff `target` is missing OR is a regular file
 * whose `(ino, sha256)` still matches the migrated `incomingIno` + `incomingSha256` (zero `await`
 * window, so neither in-place saves nor atomic editor replacements can ever be overwritten).
 */
async function restoreEntryIfUnmodified(
  journalDir: string,
  origCopy: string,
  target: string,
  entry: PublishJournalEntry,
  tag: string,
): Promise<void> {
  if (!Number.isInteger(entry.index) || entry.index < 0) {
    throw new Error("Invalid journal entry index");
  }
  const restoreTmp = path.join(journalDir, `${tag}-${entry.index}${TMP_SUFFIX}`);
  await fs.copyFile(origCopy, restoreTmp);
  await fs.chmod(restoreTmp, entry.mode & 0o7777);
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    const st = fsSync.lstatSync(target, { throwIfNoEntry: false });
    const shouldRestore =
      st === undefined ||
      (st.isFile() &&
        st.ino === entry.incomingIno &&
        typeof entry.incomingSha256 === "string" &&
        sha256Hex(fsSync.readFileSync(target)) === entry.incomingSha256);
    if (shouldRestore) {
      fsSync.renameSync(restoreTmp, target);
    } else {
      fsSync.rmSync(restoreTmp, { force: true });
    }
  } catch (err) {
    fsSync.rmSync(restoreTmp, { force: true });
    throw err;
  }
}

/**
 * Recovers an interrupted multi-file migration if a previous process crashed (`SIGKILL`) mid-batch.
 * Never deletes the journal if an entry fails to restore, so transient I/O errors remain retryable.
 */
async function recoverInterruptedUiMigration(dir: string, id: string): Promise<void> {
  const journalDir = path.join(dir, JOURNAL_DIR);
  const manifestPath = path.join(journalDir, "journal.json");
  let raw: string;
  try {
    raw = await fs.readFile(manifestPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      await fs.rm(journalDir, { recursive: true, force: true }).catch(() => {});
      return;
    }
    throw err;
  }
  const journal = JSON.parse(raw) as PublishJournal;
  const cur = await readFolder(dir, id);
  if (cur === null || cur.revision !== journal.expectedPostRevision) {
    for (const entry of journal.entries) {
      const target = resolveSafeJournalTarget(dir, entry.rel);
      if (target === null) continue;
      const origCopy = path.join(journalDir, "originals", String(entry.index));
      await restoreEntryIfUnmodified(journalDir, origCopy, target, entry, "recover");
    }
  }
  await fs.rm(journalDir, { recursive: true, force: true });
}

async function computeFolderUiUpdates(
  ts: TypeScript,
  folder: WorkbenchFolder,
  surface: RuntimeSurface,
): Promise<Map<string, string> | null> {
  const uiRoots = folder.files.filter(
    (f) => f.startsWith(`${UI_DIR}/`) && SOURCE.test(f) && !DECLARATION.test(f),
  );
  if (uiRoots.length === 0) return null;

  const rawByRel = new Map<string, string>();
  for (const rel of uiRoots) {
    try {
      rawByRel.set(rel, await fs.readFile(path.join(folder.dir, rel), "utf8"));
    } catch {
      return null;
    }
  }
  const localBarrelExports = buildLocalBarrelMap(ts, rawByRel);
  const updates = new Map<string, string>();
  for (const [rel, raw] of rawByRel) {
    const transformed = transformWorkbenchUiSource(ts, raw, rel, surface, { localBarrelExports });
    if (transformed !== null) updates.set(rel, transformed);
  }
  return updates.size > 0 ? updates : null;
}

/**
 * Compiles a workbench whose source revision is pinned by an explicit `rollback()`: tries compiling
 * the restored source directly first, and if legacy `@prismshadow/penguin-ui` wrappers fail `tsc`,
 * compiles the AST-migrated copy in hidden staging and emits the resulting `.js` into
 * `folder.dir/.build/<folder.revision>/ui/` without modifying the restored `ui/*.tsx` bytes on disk.
 */
export async function compilePinnedWorkbenchUi(
  ts: TypeScript,
  folder: WorkbenchFolder,
  runtime: UiRuntime,
): Promise<UiBuild> {
  await recoverInterruptedUiMigration(folder.dir, folder.id);
  try {
    return compileWorkbenchUi(ts, folder, runtime);
  } catch (directErr) {
    if (!(directErr instanceof WorkbenchCompileError)) throw directErr;
    const surface = runtimeSurface(ts, runtime);
    if (surface === null) throw directErr;
    const updates = await computeFolderUiUpdates(ts, folder, surface);
    if (updates === null) throw directErr;

    const base = path.dirname(folder.dir);
    await removeLeftovers(base, MIGRATE_STAGING_PREFIX).catch(() => {});
    const stageDir = path.join(
      base,
      `${MIGRATE_STAGING_PREFIX}${process.pid}.${randomBytes(6).toString("hex")}`,
    );
    const liveTarget = path.join(folder.dir, BUILD_DIR, folder.revision, UI_DIR);
    const liveStaging = `${liveTarget}.${process.pid}.${randomBytes(4).toString("hex")}.pinned${TMP_SUFFIX}`;
    try {
      for (const rel of folder.files) {
        const dest = path.join(stageDir, rel);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        const updated = updates.get(rel);
        if (updated !== undefined) await fs.writeFile(dest, updated, "utf8");
        else await fs.copyFile(path.join(folder.dir, rel), dest);
      }
      const stagedFolder = await readFolder(stageDir, folder.id);
      if (stagedFolder === null) throw directErr;
      const built = compileWorkbenchUi(ts, stagedFolder, runtime);
      built.commit();
      const emittedDir = path.join(stageDir, BUILD_DIR, stagedFolder.revision, UI_DIR);
      await fs.rm(liveStaging, { recursive: true, force: true });
      await fs.mkdir(path.dirname(liveStaging), { recursive: true });
      await fs.cp(emittedDir, liveStaging, { recursive: true });
    } catch {
      await fs.rm(liveStaging, { recursive: true, force: true }).catch(() => {});
      throw directErr;
    } finally {
      await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }

    return {
      commit() {
        const old = `${liveTarget}.${process.pid}.old`;
        fsSync.rmSync(old, { recursive: true, force: true });
        const had = fsSync.existsSync(liveTarget);
        if (had) fsSync.renameSync(liveTarget, old);
        try {
          fsSync.mkdirSync(path.dirname(liveTarget), { recursive: true });
          fsSync.renameSync(liveStaging, liveTarget);
        } catch (err) {
          if (had) fsSync.renameSync(old, liveTarget);
          throw err;
        }
        fsSync.rmSync(old, { recursive: true, force: true });
      },
      discard() {
        fsSync.rmSync(liveStaging, { recursive: true, force: true });
      },
    };
  }
}

/**
 * Automatically upgrades legacy `@prismshadow/penguin-ui` TSX pages in `folder` when `runtime`
 * provides `/primitives` and `/icons`, the migrated pages pass `compileWorkbenchUi`, and
 * `beforeWrite` records the pre-migration snapshot cleanly.
 */
export async function migrateWorkbenchUi(
  ts: TypeScript,
  folder: WorkbenchFolder,
  runtime: UiRuntime,
  opts: MigrateWorkbenchUiOptions,
): Promise<MigratedWorkbenchUi | null> {
  return withWorkbenchDirLock(folder.dir, () =>
    migrateWorkbenchUiLocked(ts, folder, runtime, opts),
  );
}

async function migrateWorkbenchUiLocked(
  ts: TypeScript,
  folder: WorkbenchFolder,
  runtime: UiRuntime,
  opts: MigrateWorkbenchUiOptions,
): Promise<MigratedWorkbenchUi | null> {
  // Re-enumerate the whole folder inside the lock so any archive/edit that landed before us wins.
  const preRecovery = await readFolder(folder.dir, folder.id);
  if (preRecovery === null || preRecovery.revision !== folder.revision) return null;

  await recoverInterruptedUiMigration(folder.dir, folder.id);
  const surface = runtimeSurface(ts, runtime);
  if (surface === null) return null;

  const initialCheck = await readFolder(folder.dir, folder.id);
  if (initialCheck === null) return null;
  const baselineRevision = initialCheck.revision;
  // Re-check `.pinned-ui-revision` INSIDE the folder lock so a concurrent `rollback()` that ran
  // while this reload waited for the lock is never undone by a queued migration!
  if ((await readPinnedUiRevision(folder.dir)) === baselineRevision) return null;

  const updates = await computeFolderUiUpdates(ts, initialCheck, surface);
  if (updates === null) return null;

  // Stage in a dot-prefixed sibling directory so `listFolders` / `isWorkbenchId` / watchers ignore it.
  const base = path.dirname(folder.dir);
  await removeLeftovers(base, MIGRATE_STAGING_PREFIX).catch(() => {});
  const stageDir = path.join(
    base,
    `${MIGRATE_STAGING_PREFIX}${process.pid}.${randomBytes(6).toString("hex")}`,
  );
  let expectedPostRevision: string;
  try {
    for (const rel of initialCheck.files) {
      const dest = path.join(stageDir, rel);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const updated = updates.get(rel);
      if (updated !== undefined) {
        await fs.writeFile(dest, updated, "utf8");
      } else {
        await fs.copyFile(path.join(folder.dir, rel), dest);
      }
    }
    const stagedFolder = await readFolder(stageDir, folder.id);
    if (stagedFolder === null) return null;
    expectedPostRevision = stagedFolder.revision;
    const probe = compileWorkbenchUi(ts, stagedFolder, runtime);
    probe.discard();
  } catch (err) {
    opts.log?.(
      `UI auto-migration skipped (${err instanceof Error ? err.message.split("\n")[0] : String(err)})`,
    );
    return null;
  } finally {
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }

  // Re-enumerate the entire folder before recording history to catch newly created or modified files.
  const beforeCommitFolder = await readFolder(folder.dir, folder.id);
  if (beforeCommitFolder === null || beforeCommitFolder.revision !== baselineRevision) return null;
  const originalFiles = await readLoadedSource(beforeCommitFolder);
  if (originalFiles === null) return null;
  const expectedOriginalBytes = new Map<string, Buffer>(
    originalFiles.map((f) => [f.rel, Buffer.from(f.body)]),
  );

  // Recording the pre-migration snapshot is mandatory: if `beforeWrite` fails, never overwrite disk.
  try {
    await opts.beforeWrite(originalFiles);
  } catch (err) {
    opts.log?.(
      `UI auto-migration aborted: pre-migration version could not be recorded (${err instanceof Error ? err.message : String(err)})`,
    );
    return null;
  }

  // Re-enumerate the entire folder AGAIN after `beforeWrite` in case an external process modified
  // or added a file (`ui/a.js`, `package.json`, etc.) while git I/O was in flight.
  const beforePublishFolder = await readFolder(folder.dir, folder.id);
  if (beforePublishFolder === null || beforePublishFolder.revision !== baselineRevision) {
    opts.log?.("UI auto-migration aborted: workbench files changed while recording history");
    return null;
  }

  // Crash-recoverable, zero-missing-file-window batch publication:
  // 1. Copy originals + write & explicit-`chmod` incoming files inside `.migrate-ui-journal/`
  //    (recording original + incoming inodes in `journal.json` before touching any live path).
  // 2. Replace each live path via synchronous `lstatSync` + `renameSync` (zero `await` window,
  //    zero missing-file window).
  // 3. Re-walk `readFolder`: if `nextFolder.revision !== expectedPostRevision` or any step threw,
  //    restore only inodes matching our `incomingIno` so concurrent external saves are never lost!
  const changedFiles = [...updates.keys()].sort();
  const journalDir = path.join(folder.dir, JOURNAL_DIR);
  await fs.rm(journalDir, { recursive: true, force: true }).catch(() => {});
  const incomingDir = path.join(journalDir, "incoming");
  const originalsDir = path.join(journalDir, "originals");
  await fs.mkdir(incomingDir, { recursive: true });
  await fs.mkdir(originalsDir, { recursive: true });

  const entries: PublishJournalEntry[] = [];
  const rollbackPublished = async () => {
    for (const entry of [...entries].reverse()) {
      const target = resolveSafeJournalTarget(folder.dir, entry.rel);
      if (target === null) continue;
      const origCopy = path.join(originalsDir, String(entry.index));
      await restoreEntryIfUnmodified(journalDir, origCopy, target, entry, "undo");
    }
  };

  try {
    for (const [i, rel] of changedFiles.entries()) {
      const current = path.join(folder.dir, rel);
      const st = await fs.lstat(current);
      if (!st.isFile()) throw new Error(`Expected regular file at ${rel}`);
      const origCopy = path.join(originalsDir, String(i));
      await fs.copyFile(current, origCopy);
      const copiedBytes = await fs.readFile(origCopy);
      const expected = expectedOriginalBytes.get(rel);
      if (!expected || Buffer.compare(copiedBytes, expected) !== 0) {
        throw new Error(`Concurrent modification detected in ${rel}`);
      }
      const incPath = path.join(incomingDir, String(i));
      const incBytes = Buffer.from(updates.get(rel)!, "utf8");
      await fs.writeFile(incPath, incBytes);
      await fs.chmod(incPath, st.mode & 0o7777);
      const incStat = await fs.lstat(incPath);
      entries.push({
        index: i,
        rel,
        mode: st.mode & 0o7777,
        origIno: st.ino,
        origMtimeMs: st.mtimeMs,
        origSize: st.size,
        incomingIno: incStat.ino,
        incomingSha256: sha256Hex(incBytes),
      });
    }

    const journalTmp = path.join(journalDir, `journal.json${TMP_SUFFIX}`);
    await fs.writeFile(
      journalTmp,
      JSON.stringify({ expectedPostRevision, entries } satisfies PublishJournal),
      "utf8",
    );
    await fs.rename(journalTmp, path.join(journalDir, "journal.json"));

    // Synchronous stat-verify + atomic `renameSync` loop: zero `await` boundary between verifying
    // the live file's inode/mtime/size and replacing it, and zero instant where any file is absent!
    for (const entry of entries) {
      const current = path.join(folder.dir, entry.rel);
      const incPath = path.join(incomingDir, String(entry.index));
      const nowSt = fsSync.lstatSync(current);
      if (
        !nowSt.isFile() ||
        nowSt.ino !== entry.origIno ||
        nowSt.mtimeMs !== entry.origMtimeMs ||
        nowSt.size !== entry.origSize
      ) {
        throw new Error(`Concurrent modification detected in ${entry.rel}`);
      }
      fsSync.renameSync(incPath, current);
    }
  } catch (err) {
    try {
      await rollbackPublished();
    } catch (undoErr) {
      opts.log?.(
        `UI auto-migration rollback incomplete; originals kept in ${originalsDir}: ${undoErr instanceof Error ? undoErr.message : String(undoErr)}`,
      );
      throw new AggregateError(
        [err, undoErr],
        `UI auto-migration failed and could not roll back (${originalsDir})`,
      );
    }
    await fs.rm(journalDir, { recursive: true, force: true }).catch(() => {});
    opts.log?.(
      `UI auto-migration aborted during publish (${err instanceof Error ? err.message : String(err)})`,
    );
    return null;
  }

  const nextFolder = await readFolder(folder.dir, folder.id);
  if (nextFolder === null || nextFolder.revision !== expectedPostRevision) {
    opts.log?.(
      "UI auto-migration rolled back: concurrent tree change detected at post-publish check",
    );
    // Do not swallow `rollbackPublished()` errors: if rollback fails transiently, `.migrate-ui-journal.penguin-tmp`
    // must remain on disk so the next load recovers cleanly!
    await rollbackPublished();
    await fs.rm(journalDir, { recursive: true, force: true }).catch(() => {});
    return null;
  }

  await fs.rm(journalDir, { recursive: true, force: true }).catch(() => {});
  opts.log?.(
    `migrated ${changedFiles.length} legacy UI file(s) (${changedFiles.join(", ")}) -> @${nextFolder.revision}`,
  );
  return { folder: nextFolder, changedFiles };
}
