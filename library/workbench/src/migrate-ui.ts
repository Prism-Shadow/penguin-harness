/**
 * Automatic AST migration of a workbench's legacy `@prismshadow/penguin-ui` TSX pages onto
 * `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`.
 *
 * Unlike a workbench's server handler (which compiles against the `.harness/plugin.d.ts` snapshot
 * written when the workbench was created), TSX pages under `ui/` compile against the live page
 * runtime this server carries (./compile-ui.ts, ./ui-runtime.ts). Once the legacy prop-based
 * wrappers (`Modal`, `ConfirmModal`, `Dropdown`, `Menu*`, `Notice*`, `FieldLabel`, `GlyphIcon`)
 * are retired from `@prismshadow/penguin-ui`, an older user-authored or imported workbench whose
 * `ui/*.tsx` still names them would fail `compileWorkbenchUi` on reload or archive import.
 *
 * This module upgrades those `ui/*.tsx` / `ui/*.ts` sources deterministically with the TypeScript
 * AST before `compileWorkbenchUi` runs:
 *
 *   1. **Capability gate**: runs only when `runtime.manifest.imports` provides both
 *      `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`.
 *   2. **Idempotent fast path**: files that do not import `@prismshadow/penguin-ui` (or import
 *      only root-owned exports with no legacy JSX patterns) return untouched with zero disk I/O.
 *   3. **Pre-flight compile gate**: transformed files are staged outside the workbench folder and
 *      checked through the real `compileWorkbenchUi(ts, staged, runtime)` first. If any diagnostic
 *      remains (for instance an opaque `<Modal {...dynamicProps} />` spread), the staging copy is
 *      discarded and the user's source on disk is left byte-for-byte untouched.
 *   4. **Version-history preservation**: before writing verified changes into `ui/`, `beforeWrite`
 *      records the pre-migration source in `agent_state.git/`, so the original version stays
 *      restorable beside the migrated one.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { compileWorkbenchUi } from "./compile-ui.js";
import type { SourceFile as RepoSourceFile } from "./repo.js";
import { readFolder, readLoadedSource, TMP_SUFFIX, UI_DIR, type WorkbenchFolder } from "./store.js";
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

/**
 * Root exports whose names also exist in `/icons`, but render distinct components or marks on
 * `@prismshadow/penguin-ui` and must never be redirected to `/icons`.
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
]);

const LEGACY_REMOVED_IMPORTS = new Set([
  "Modal",
  "ModalProps",
  "ConfirmModal",
  "ConfirmModalProps",
  "Dropdown",
  "DropdownProps",
  "Menu",
  "MenuProps",
  "MenuItem",
  "MenuItemProps",
  "MenuRadioItem",
  "MenuRadioItemProps",
  "MenuSeparator",
  "MenuLabel",
  "Notice",
  "NoticeProps",
  "NoticeStrip",
  "FieldLabel",
  "GlyphIcon",
  "GlyphIconProps",
]);

const IMPORT_RENAMES: Readonly<Record<string, { target: "primitives" | "icons"; name: string }>> = {
  NoticeStripTone: { target: "primitives", name: "AlertStripTone" },
  NoticeVariant: { target: "primitives", name: "AlertVariant" },
  NoticeAction: { target: "primitives", name: "AlertAction" },
  NoticeDismiss: { target: "primitives", name: "AlertDismiss" },
};

/** Exact `ICONS.<key>` → collision-free named component in `@prismshadow/penguin-ui/icons`. */
const ICON_KEY_TO_COMPONENT: Readonly<Record<string, string>> = {
  robot: "BotIcon",
  robotPair: "BotPairIcon",
  robotPlus: "BotPlusIcon",
  user: "UserIcon",
  userCircle: "CircleUserIcon",
  userPlus: "UserPlusIcon",
  users: "UsersIcon",
  brain: "BrainIcon",
  eye: "EyeIcon",
  eyeOff: "EyeOffIcon",
  chip: "CpuIcon",
  server: "ServerIcon",
  monitor: "MonitorIcon",
  hardDrive: "HardDriveIcon",
  keyboard: "KeyboardIcon",
  keyboardChevronDown: "KeyboardChevronDownIcon",
  keyboardChevronUp: "KeyboardChevronUpIcon",
  trophy: "TrophyIcon",
  terminalWindow: "SquareTerminalIcon",
  terminalPrompt: "TerminalIcon",
  building: "Building2Icon",
  doorOpen: "DoorOpenIcon",
  bookOpen: "BookOpenIcon",
  globe: "GlobeIcon",
  house: "HouseIcon",
  puzzle: "PuzzleIcon",
  fishHook: "WebhookIcon",
  wand: "WandSparklesIcon",
  hand: "HandIcon",
  gear: "SettingsIcon",
  pin: "PinIcon",
  star: "StarIcon",
  wrench: "WrenchIcon",
  plug: "PlugIcon",
  plugLifted: "UnplugIcon",
  key: "KeyIcon",
  keyOff: "KeyOffIcon",
  shieldAlert: "ShieldAlertIcon",
  shieldHalf: "ShieldHalfIcon",
  shieldCheck: "ShieldCheckIcon",
  shieldOff: "ShieldOffIcon",
  database: "DatabaseIcon",
  gauge: "GaugeIcon",
  target: "TargetIcon",
  targetArrow: "TargetArrowIcon",
  coin: "CoinsIcon",
  dollarCircle: "CircleDollarSignIcon",
  lightbulb: "LightbulbIcon",
  bell: "BellIcon",
  zap: "ZapIcon",
  sun: "SunIcon",
  moon: "MoonIcon",
  sunrise: "SunriseIcon",
  clock: "ClockIcon",
  clockCompact: "ClockCompactIcon",
  history: "HistoryIcon",
  calendar: "CalendarIcon",
  alarmClock: "AlarmClockIcon",
  hourglass: "HourglassIcon",
  file: "FileIcon",
  filePlus: "FilePlusIcon",
  penLine: "PenLineIcon",
  pencil: "PencilIcon",
  folder: "FolderIcon",
  folderPlus: "FolderPlusIcon",
  folderOpen: "FolderOpenIcon",
  upload: "UploadGlyphIcon",
  download: "DownloadGlyphIcon",
  arrowUpFromLine: "ArrowUpFromLineIcon",
  arrowDownToLine: "ArrowDownToLineIcon",
  arrowUpDown: "ArrowUpDownIcon",
  copy: "CopyIcon",
  clipboard: "ClipboardIcon",
  paperclip: "PaperclipIcon",
  check: "CheckGlyphIcon",
  archive: "ArchiveIcon",
  archiveRestore: "ArchiveRestoreIcon",
  trash: "Trash2Icon",
  ellipsis: "MoreHorizontalIcon",
  quote: "QuoteIcon",
  wrapText: "WrapTextIcon",
  textLines: "AlignLeftIcon",
  hash: "HashIcon",
  percent: "PercentIcon",
  copyright: "CopyrightIcon",
  messagePlus: "MessageSquarePlusIcon",
  bubbleLines: "MessageCircleTextIcon",
  paperPlane: "SendIcon",
  airplane: "PlaneIcon",
  externalLink: "ExternalLinkIcon",
  signIn: "LogInIcon",
  signOut: "LogOutIcon",
  chainLink: "Link2Icon",
  angleBrackets: "CodeIcon",
  refresh: "RefreshCwIcon",
  rotateCw: "RotateCwIcon",
  rotateCcw: "RotateCcwIcon",
  plus: "PlusGlyphIcon",
  minus: "MinusIcon",
  cross: "XIcon",
  microphone: "MicIcon",
  speaker: "Volume2Icon",
  play: "PlayIcon",
  pause: "PauseIcon",
  search: "SearchIcon",
  undo: "Undo2Icon",
  image: "PictureIcon",
  sliders: "SlidersVerticalIcon",
  sparkle: "SparkleIcon",
  sparkles: "SparklesIcon",
  arrowLeft: "ArrowLeftIcon",
  chevronLeft: "ChevronLeftIcon",
  chevronRight: "ChevronRightIcon",
  chevronDown: "ChevronDownIcon",
  chevronUp: "ChevronUpIcon",
  chevronsDownUp: "ChevronsDownUpIcon",
  chevronLeftPipe: "PanelLeftCloseIcon",
  chevronRightPipe: "PanelLeftOpenIcon",
  arrowLeftCentered: "ArrowLeftCenteredIcon",
  arrowRightCentered: "ArrowRightIcon",
  arrowUp: "ArrowUpIcon",
  arrowDown: "ArrowDownIcon",
  arrowUpRight: "ArrowUpRightIcon",
  letterMArrow: "LetterMArrowIcon",
  panelBottom: "PanelBottomIcon",
  panelRight: "PanelRightIcon",
  panelLeft: "PanelLeftIcon",
  panelLeftText: "PanelLeftTextIcon",
  rectangle: "RectangleHorizontalIcon",
  rectangleCheck: "RectangleCheckIcon",
  square: "SquareIcon",
  squareStack: "SquareStackIcon",
  anvil: "AnvilIcon",
  appWindow: "AppWindowIcon",
  boxArrowOut: "SquareArrowOutUpRightIcon",
  tiles: "LayoutPanelTopIcon",
  dashboard: "LayoutDashboardIcon",
  layoutGrid: "LayoutGridIcon",
  layoutList: "LayoutListIcon",
  cornersOut: "Maximize2Icon",
  cornersIn: "Minimize2Icon",
  network: "NetworkIcon",
  gitBranch: "GitBranchIcon",
  kanban: "KanbanIcon",
  barChart: "BarChart3Icon",
  menu: "MenuIcon",
  slidersHorizontal: "SlidersHorizontalIcon",
  info: "InfoIcon",
  alertCircle: "AlertCircleIcon",
  helpCircle: "HelpCircleIcon",
  triangleAlert: "AlertTriangleIcon",
  checkCircle: "CheckCircle2Icon",
  xCircle: "XCircleIcon",
  stopCircle: "StopCircleIcon",
  compress: "MinimizeIcon",
  pulse: "PulseIcon",
};

const KNOWN_MODAL_ATTRS = new Set([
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
  "title",
  "description",
  "actions",
  "level",
  "info",
  "className",
]);

const KNOWN_TABS_ATTRS = new Set(["items", "active", "onChange", "className"]);

export interface RuntimeSurface {
  primitives: Set<string>;
  icons: Set<string>;
  /** Whether `AlertDialogContentProps.glyph` accepts `ReactNode` (vs `string` only). */
  alertDialogAcceptsNodeGlyph?: boolean;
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
  const m = dtsText.match(/AlertDialogContent[\s\S]{0,400}?glyph\?:\s*([^;\n}]+)/);
  return m !== null && /ReactNode|ReactElement/.test(m[1] ?? "");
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
  };
  surfaceCache.set(runtime, parsed);
  return parsed;
}

/** Collects non-import, non-member-name identifier references across a parsed file's statements. */
function collectBodyIdentifiers(ts: TypeScript, sf: TsSourceFile): Set<string> {
  const refs = new Set<string>();
  const walk = (node: TsNode) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) {
      const parent = node.parent;
      if (parent && ts.isPropertyAccessExpression(parent) && parent.name === node) return;
      if (parent && ts.isPropertyAssignment(parent) && parent.name === node) return;
      if (parent && ts.isPropertySignature(parent) && parent.name === node) return;
      if (parent && ts.isMethodDeclaration(parent) && parent.name === node) return;
      if (parent && ts.isMethodSignature(parent) && parent.name === node) return;
      if (parent && ts.isJsxAttribute(parent) && parent.name === node) return;
      refs.add(node.text);
      return;
    }
    ts.forEachChild(node, walk);
  };
  for (const stmt of sf.statements) walk(stmt);
  return refs;
}

/** Collects top-level declared binding names outside `@prismshadow/penguin-ui*` imports. */
function collectUserDeclaredNames(ts: TypeScript, sf: TsSourceFile): Set<string> {
  const declared = new Set<string>();
  const addBindingName = (name: import("typescript").BindingName) => {
    if (ts.isIdentifier(name)) {
      declared.add(name.text);
    } else {
      for (const el of name.elements) {
        if (!ts.isOmittedExpression(el)) addBindingName(el.name);
      }
    }
  };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      if (
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        (stmt.moduleSpecifier.text === ROOT_SPEC ||
          stmt.moduleSpecifier.text === PRIMITIVES_SPEC ||
          stmt.moduleSpecifier.text === ICONS_SPEC)
      ) {
        continue;
      }
      const clause = stmt.importClause;
      if (!clause) continue;
      if (clause.name) declared.add(clause.name.text);
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          declared.add(clause.namedBindings.name.text);
        } else {
          for (const el of clause.namedBindings.elements) declared.add(el.name.text);
        }
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) addBindingName(decl.name);
    } else if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isEnumDeclaration(stmt)) &&
      stmt.name
    ) {
      declared.add(stmt.name.text);
    }
  }
  return declared;
}

interface AttrInfo {
  name: string;
  rawAttr: string;
  /** Initializer as JSX attribute suffix (e.g. `={expr}` or `="lit"`), or `""` for boolean shorthand. */
  attrRhs: string;
  /** Unwrapped JS expression text (e.g. `"Title"` or `foo`), or `"true"` for boolean shorthand. */
  exprText: string;
  /** Value suitable inside JSX children (e.g. `Title` for string literal `"Title"`, `{expr}` otherwise). */
  asChildText: string;
  isStringLiteral: boolean;
  /** Static boolean value when `attr` is shorthand (`true`) or `={true}` / `={false}`, else `null`. */
  staticBoolean: boolean | null;
  rawInitializerNode?: TsNode;
}

/** Transforms a single TSX/TS workbench UI file; returns `null` when no migration applies. */
export function transformWorkbenchUiSource(
  ts: TypeScript,
  sourceText: string,
  fileName: string,
  surface: RuntimeSurface,
): string | null {
  if (!sourceText.includes(ROOT_SPEC)) return null;

  const isTsx = fileName.endsWith(".tsx");
  const sf = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  // Pre-scan `@prismshadow/penguin-ui*` imports so JSX rewriting only touches symbols actually
  // bound from `@prismshadow/penguin-ui` (supporting aliases and never touching local components).
  const localToRootImported = new Map<string, string>();
  const existingPrimLocalByImported = new Map<string, string>();
  const existingIconLocalByImported = new Map<string, string>();

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    const clause = stmt.importClause;
    if (
      !clause ||
      clause.name ||
      !clause.namedBindings ||
      !ts.isNamedImports(clause.namedBindings)
    ) {
      continue;
    }
    for (const el of clause.namedBindings.elements) {
      if (clause.isTypeOnly || el.isTypeOnly) continue;
      const imported = (el.propertyName ?? el.name).text;
      const local = el.name.text;
      if (mod === ROOT_SPEC) {
        localToRootImported.set(local, imported);
      } else if (mod === PRIMITIVES_SPEC) {
        existingPrimLocalByImported.set(imported, local);
      } else if (mod === ICONS_SPEC) {
        existingIconLocalByImported.set(imported, local);
      }
    }
  }

  const userDeclared = collectUserDeclaredNames(ts, sf);
  const addedPrimitives = new Map<string, string>(); // imported -> local
  const addedIcons = new Map<string, string>(); // imported -> local
  let touchedJsx = false;

  /** Returns the collision-safe local identifier for a newly required `/primitives` export. */
  function usePrim(imported: string): string {
    const existing = existingPrimLocalByImported.get(imported) ?? addedPrimitives.get(imported);
    if (existing !== undefined) {
      addedPrimitives.set(imported, existing);
      return existing;
    }
    for (const [loc, rootImp] of localToRootImported) {
      if (
        rootImp === imported &&
        surface.primitives.has(imported) &&
        !PROTECTED_ROOT_EXPORTS.has(imported)
      ) {
        addedPrimitives.set(imported, loc);
        return loc;
      }
    }
    let local = imported;
    if (
      userDeclared.has(local) ||
      (localToRootImported.has(local) &&
        !LEGACY_REMOVED_IMPORTS.has(localToRootImported.get(local)!))
    ) {
      local = `__ui_${imported}`;
      let n = 2;
      while (userDeclared.has(local) || localToRootImported.has(local)) {
        local = `__ui_${imported}_${n++}`;
      }
    }
    addedPrimitives.set(imported, local);
    return local;
  }

  /** Returns the collision-safe local identifier for a newly required `/icons` export. */
  function useIcon(imported: string): string {
    const existing = existingIconLocalByImported.get(imported) ?? addedIcons.get(imported);
    if (existing !== undefined) {
      addedIcons.set(imported, existing);
      return existing;
    }
    let local = imported;
    if (
      userDeclared.has(local) ||
      (localToRootImported.has(local) &&
        !LEGACY_REMOVED_IMPORTS.has(localToRootImported.get(local)!))
    ) {
      local = `__ui_${imported}`;
      let n = 2;
      while (userDeclared.has(local) || localToRootImported.has(local)) {
        local = `__ui_${imported}_${n++}`;
      }
    }
    addedIcons.set(imported, local);
    return local;
  }

  /** Recursively rewrites `node` (including `node` itself when it is JSX) and returns its source slice. */
  function rewriteSlice(node: TsNode): string {
    const direct = transformJsxNode(node);
    if (direct !== null) return direct;

    const patches: { start: number; end: number; text: string }[] = [];
    const visitChildren = (parent: TsNode) => {
      ts.forEachChild(parent, (child) => {
        const replaced = transformJsxNode(child);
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
    map: Map<string, AttrInfo>;
    order: AttrInfo[];
  } {
    const map = new Map<string, AttrInfo>();
    const order: AttrInfo[] = [];
    let hasSpread = false;
    for (const prop of properties) {
      if (ts.isJsxSpreadAttribute(prop)) {
        hasSpread = true;
        continue;
      }
      const name = prop.name.getText(sf);
      if (!prop.initializer) {
        const info: AttrInfo = {
          name,
          rawAttr: name,
          attrRhs: "",
          exprText: "true",
          asChildText: "{true}",
          isStringLiteral: false,
          staticBoolean: true,
        };
        map.set(name, info);
        order.push(info);
        continue;
      }
      if (ts.isStringLiteral(prop.initializer)) {
        const rawLit = rewriteSlice(prop.initializer);
        const info: AttrInfo = {
          name,
          rawAttr: `${name}=${rawLit}`,
          attrRhs: `=${rawLit}`,
          exprText: rawLit,
          asChildText: prop.initializer.text,
          isStringLiteral: true,
          staticBoolean: null,
          rawInitializerNode: prop.initializer,
        };
        map.set(name, info);
        order.push(info);
      } else if (ts.isJsxExpression(prop.initializer) && prop.initializer.expression) {
        const exprNode = prop.initializer.expression;
        const expr = rewriteSlice(exprNode);
        const staticBoolean =
          exprNode.kind === ts.SyntaxKind.TrueKeyword
            ? true
            : exprNode.kind === ts.SyntaxKind.FalseKeyword
              ? false
              : null;
        const info: AttrInfo = {
          name,
          rawAttr: `${name}={${expr}}`,
          attrRhs: `={${expr}}`,
          exprText: expr,
          asChildText: `{${expr}}`,
          isStringLiteral: false,
          staticBoolean,
          rawInitializerNode: exprNode,
        };
        map.set(name, info);
        order.push(info);
      }
    }
    return { hasSpread, map, order };
  }

  function rewriteChildren(children: readonly TsJsxChild[]): string {
    return children
      .map((child) => {
        const replaced = transformJsxNode(child);
        return replaced !== null ? replaced : rewriteSlice(child);
      })
      .join("");
  }

  function resolveStaticIconKey(exprNode: TsNode | undefined): string | null {
    if (!exprNode) return null;
    if (
      ts.isPropertyAccessExpression(exprNode) &&
      ts.isIdentifier(exprNode.expression) &&
      localToRootImported.get(exprNode.expression.text) === "ICONS"
    ) {
      return exprNode.name.text;
    }
    if (
      ts.isElementAccessExpression(exprNode) &&
      ts.isIdentifier(exprNode.expression) &&
      localToRootImported.get(exprNode.expression.text) === "ICONS" &&
      ts.isStringLiteralLike(exprNode.argumentExpression)
    ) {
      return exprNode.argumentExpression.text;
    }
    return null;
  }

  function transformModal(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
    for (const a of order) {
      if (!KNOWN_MODAL_ATTRS.has(a.name)) return null;
    }
    const open = map.get("open");
    const title = map.get("title");
    if (!open || !title) return null;

    const headerless = map.get("headerless");
    const bare = map.get("bare");
    // Dynamic non-literal `headerless={cond}` or `bare={cond}` is rare; bail out if non-static.
    if (headerless !== undefined && headerless.staticBoolean === null) return null;
    if (bare !== undefined && bare.staticBoolean === null) return null;
    const isHeaderless = headerless?.staticBoolean === true;
    const isBare = bare?.staticBoolean === true;

    const dialogTag = usePrim("Dialog");
    const contentTag = usePrim("DialogContent");
    const onClose = map.get("onClose");
    const dialogAttrs = [open.rawAttr, ...(onClose ? [onClose.rawAttr] : [])].join(" ");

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

    const childrenText = ts.isJsxElement(node) ? rewriteChildren(node.children) : "";
    let bodyJsx = childrenText;
    if (!isBare) {
      const bodyTag = usePrim("DialogBody");
      bodyJsx = `<${bodyTag}>${childrenText}</${bodyTag}>`;
    }

    const footer = map.get("footer");
    let footerJsx = "";
    if (footer !== undefined) {
      const footerTag = usePrim("DialogFooter");
      footerJsx = `<${footerTag}>${footer.asChildText}</${footerTag}>`;
    }

    const contentOpen = contentAttrs.length
      ? `<${contentTag} ${contentAttrs.join(" ")}>`
      : `<${contentTag}>`;
    touchedJsx = true;
    return `<${dialogTag} ${dialogAttrs}>${contentOpen}${headerJsx}${bodyJsx}${footerJsx}</${contentTag}></${dialogTag}>`;
  }

  function transformConfirmModal(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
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

    const rootTag = usePrim("AlertDialog");
    const contentTag = usePrim("AlertDialogContent");
    const bodyTag = usePrim("AlertDialogBody");
    const footerTag = usePrim("AlertDialogFooter");
    const cancelTag = usePrim("AlertDialogCancel");
    const actionTag = usePrim("AlertDialogAction");

    const onClose = map.get("onClose");
    const rootAttrs = [open.rawAttr, ...(onClose ? [onClose.rawAttr] : [])].join(" ");

    const contentAttrList = [title.rawAttr];
    if (map.get("tone")) contentAttrList.push(map.get("tone")!.rawAttr);
    const glyphAttr = map.get("glyph");
    if (glyphAttr) {
      const iconKey = resolveStaticIconKey(glyphAttr.rawInitializerNode);
      const iconComp = iconKey ? ICON_KEY_TO_COMPONENT[iconKey] : undefined;
      if (iconComp && surface.icons.has(iconComp) && surface.alertDialogAcceptsNodeGlyph) {
        const iconLocal = useIcon(iconComp);
        contentAttrList.push(`glyph={<${iconLocal} />}`);
      } else {
        contentAttrList.push(glyphAttr.rawAttr);
      }
    }
    if (map.get("widthClass")) contentAttrList.push(map.get("widthClass")!.rawAttr);

    const busy = map.get("busy");
    const confirmDisabled = map.get("confirmDisabled");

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
      secondaryJsx = `<${btnTag} ${secAttrs}>${secondaryLabel.asChildText}</${btnTag}>`;
    }

    let actionDisabledAttr: string | null = null;
    if (busy && confirmDisabled) {
      actionDisabledAttr = `disabled={(${busy.exprText}) || (${confirmDisabled.exprText})}`;
    } else if (busy) {
      actionDisabledAttr = `disabled${busy.attrRhs}`;
    } else if (confirmDisabled) {
      actionDisabledAttr = `disabled${confirmDisabled.attrRhs}`;
    }
    const actionAttrs = [
      ...(actionDisabledAttr ? [actionDisabledAttr] : []),
      `onClick${onConfirm.attrRhs}`,
    ].join(" ");

    const childrenText = ts.isJsxElement(node) ? rewriteChildren(node.children) : "";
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

  function transformDropdown(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
    for (const a of order) {
      if (!KNOWN_DROPDOWN_ATTRS.has(a.name)) return null;
    }
    const button = map.get("button");
    if (!button) return null;

    const rootTag = usePrim("DropdownMenu");
    const triggerTag = usePrim("DropdownMenuTrigger");
    const contentTag = usePrim("DropdownMenuContent");

    const rootAttrs: string[] = [];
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

    const meaningful = ts.isJsxElement(node)
      ? node.children.filter((c) => !(ts.isJsxText(c) && c.getText(sf).trim() === ""))
      : [];
    let innerBody = "";
    if (
      meaningful.length === 1 &&
      ts.isJsxElement(meaningful[0]!) &&
      localToRootImported.get(meaningful[0]!.openingElement.tagName.getText(sf)) === "Menu"
    ) {
      const menuEl = meaningful[0]!;
      const menuParsed = parseAttrs(menuEl.openingElement.attributes.properties);
      if (menuParsed.hasSpread) return null;
      if (menuParsed.map.get("label")) contentAttrs.push(menuParsed.map.get("label")!.rawAttr);
      if (menuParsed.map.get("density")) contentAttrs.push(menuParsed.map.get("density")!.rawAttr);
      if (menuParsed.map.get("className")) {
        contentAttrs.push(`menuListClassName${menuParsed.map.get("className")!.attrRhs}`);
      }
      innerBody = rewriteChildren(menuEl.children);
    } else {
      contentAttrs.push("bare");
      innerBody = ts.isJsxElement(node) ? rewriteChildren(node.children) : "";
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
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
    const targetTag = usePrim(isRadio ? "DropdownMenuRadioItem" : "DropdownMenuItem");

    const label = map.get("label");
    const nextAttrs: string[] = [];
    for (const info of order) {
      if (info.name === "label") continue;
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
          nextAttrs.push(`icon={<${iconLocal} />}`);
          continue;
        }
      }
      nextAttrs.push(info.rawAttr);
    }

    const existingChildren = ts.isJsxElement(node) ? rewriteChildren(node.children) : "";
    const body = label ? label.asChildText : existingChildren;
    touchedJsx = true;
    const attrStr = nextAttrs.length ? ` ${nextAttrs.join(" ")}` : "";
    return body ? `<${targetTag}${attrStr}>${body}</${targetTag}>` : `<${targetTag}${attrStr} />`;
  }

  function transformNotice(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
    const alertTag = usePrim("Alert");

    const title = map.get("title");
    const nextAttrs: string[] = [];
    for (const info of order) {
      if (info.name === "title") continue;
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
      const titleTag = usePrim("AlertTitle");
      inner += `<${titleTag}>${title.asChildText}</${titleTag}>`;
    }
    const childrenText = ts.isJsxElement(node) ? rewriteChildren(node.children) : "";
    if (childrenText.trim() !== "") {
      const descTag = usePrim("AlertDescription");
      inner += `<${descTag}>${childrenText}</${descTag}>`;
    }
    touchedJsx = true;
    const attrStr = nextAttrs.length ? ` ${nextAttrs.join(" ")}` : "";
    return `<${alertTag}${attrStr}>${inner}</${alertTag}>`;
  }

  function transformCardHeader(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
    const title = map.get("title");
    if (!title) return null;
    for (const a of order) {
      if (!KNOWN_CARD_HEADER_ATTRS.has(a.name)) return null;
    }

    const headerTag = usePrim("CardHeader");
    const titleTag = usePrim("CardTitle");
    const className = map.get("className");
    const level = map.get("level");
    const info = map.get("info");
    const description = map.get("description");
    const actions = map.get("actions");

    const titleAttrs = [...(level ? [level.rawAttr] : []), ...(info ? [info.rawAttr] : [])].join(
      " ",
    );
    let inner = `<${titleTag}${titleAttrs ? ` ${titleAttrs}` : ""}>${title.asChildText}</${titleTag}>`;
    if (description !== undefined) {
      const descTag = usePrim("CardDescription");
      inner += `<${descTag}>${description.asChildText}</${descTag}>`;
    }
    if (actions !== undefined) {
      const actionTag = usePrim("CardAction");
      inner += `<${actionTag}>${actions.asChildText}</${actionTag}>`;
    }
    touchedJsx = true;
    return `<${headerTag}${className ? ` ${className.rawAttr}` : ""}>${inner}</${headerTag}>`;
  }

  function transformTabs(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
    const itemsAttr = map.get("items");
    const active = map.get("active");
    const onChange = map.get("onChange");
    if (!itemsAttr || !active || !onChange || !itemsAttr.rawInitializerNode) return null;
    for (const a of order) {
      if (!KNOWN_TABS_ATTRS.has(a.name)) return null;
    }
    if (!ts.isArrayLiteralExpression(itemsAttr.rawInitializerNode)) return null;

    const triggerTag = usePrim("TabsTrigger");
    const triggers: string[] = [];
    for (const el of itemsAttr.rawInitializerNode.elements) {
      if (!ts.isObjectLiteralExpression(el)) return null;
      let keyAttr: string | null = null;
      let labelChild: string | null = null;
      const extra: string[] = [];
      for (const p of el.properties) {
        if (!ts.isPropertyAssignment(p) || !ts.isIdentifier(p.name)) return null;
        const propName = p.name.text;
        const valText = rewriteSlice(p.initializer);
        if (propName === "key") {
          keyAttr = ts.isStringLiteral(p.initializer) ? `value=${valText}` : `value={${valText}}`;
        } else if (propName === "label") {
          labelChild = ts.isStringLiteral(p.initializer) ? p.initializer.text : `{${valText}}`;
        } else if (propName === "badge" || propName === "disabled") {
          extra.push(
            ts.isStringLiteral(p.initializer)
              ? `${propName}=${valText}`
              : `${propName}={${valText}}`,
          );
        } else {
          return null;
        }
      }
      if (keyAttr === null || labelChild === null) return null;
      triggers.push(
        `<${triggerTag} ${[keyAttr, ...extra].join(" ")}>${labelChild}</${triggerTag}>`,
      );
    }

    const tabsTag = usePrim("Tabs");
    const listTag = usePrim("TabsList");
    const className = map.get("className");
    touchedJsx = true;
    return (
      `<${tabsTag} value${active.attrRhs} onValueChange${onChange.attrRhs}>` +
      `<${listTag}${className ? ` ${className.rawAttr}` : ""}>${triggers.join("")}</${listTag}>` +
      `</${tabsTag}>`
    );
  }

  function transformGlyphIcon(node: TsJsxElement | TsJsxSelfClosingElement): string | null {
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const { hasSpread, map, order } = parseAttrs(opening.attributes.properties);
    if (hasSpread) return null;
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

  function renameSimpleTag(
    node: TsJsxElement | TsJsxSelfClosingElement,
    importedTarget: string,
  ): string {
    const targetTag = usePrim(importedTarget);
    touchedJsx = true;
    if (ts.isJsxSelfClosingElement(node)) {
      const attrs = rewriteSlice(node.attributes);
      return `<${targetTag}${attrs ? ` ${attrs.trimStart()}` : ""} />`;
    }
    const attrs = rewriteSlice(node.openingElement.attributes);
    const children = rewriteChildren(node.children);
    return `<${targetTag}${attrs ? ` ${attrs.trimStart()}` : ""}>${children}</${targetTag}>`;
  }

  function transformJsxNode(node: TsNode): string | null {
    if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return null;
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const localTag = opening.tagName.getText(sf);
    const importedTag = localToRootImported.get(localTag);
    if (importedTag === undefined) return null;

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
      default:
        return null;
    }
  }

  // First rewrite all non-import statements (JSX bodies)
  const bodyPatches: { start: number; end: number; text: string }[] = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) continue;
    const replaced = rewriteSlice(stmt);
    const orig = sourceText.slice(stmt.getStart(sf), stmt.getEnd());
    if (replaced !== orig) {
      bodyPatches.push({ start: stmt.getStart(sf), end: stmt.getEnd(), text: replaced });
    }
  }

  // Apply body patches to inspect remaining real AST identifier references (never regexing strings/comments)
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
  const referencedInBody = collectBodyIdentifiers(ts, previewSf);
  const isReferencedInBody = (ident: string): boolean => referencedInBody.has(ident);

  interface SpecEntry {
    imported: string;
    local: string;
    typeOnly: boolean;
  }

  const rootSpecs = new Map<string, SpecEntry>();
  const primSpecs = new Map<string, SpecEntry>();
  const iconSpecs = new Map<string, SpecEntry>();
  const targetImportNodes: import("typescript").ImportDeclaration[] = [];
  let hasRootImport = false;
  let movedImport = false;

  const putSpec = (map: Map<string, SpecEntry>, entry: SpecEntry) => {
    const key = `${entry.imported}:${entry.local}`;
    const prev = map.get(key);
    if (!prev) map.set(key, entry);
    else if (!entry.typeOnly && prev.typeOnly) map.set(key, { ...prev, typeOnly: false });
  };

  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    if (mod !== ROOT_SPEC && mod !== PRIMITIVES_SPEC && mod !== ICONS_SPEC) continue;
    const clause = stmt.importClause;
    if (
      !clause ||
      clause.name ||
      !clause.namedBindings ||
      !ts.isNamedImports(clause.namedBindings)
    ) {
      continue;
    }
    targetImportNodes.push(stmt);
    const clauseTypeOnly = clause.isTypeOnly;
    for (const el of clause.namedBindings.elements) {
      const imported = (el.propertyName ?? el.name).text;
      const local = el.name.text;
      const typeOnly = clauseTypeOnly || el.isTypeOnly;

      if (mod === PRIMITIVES_SPEC) {
        putSpec(primSpecs, { imported, local, typeOnly });
        continue;
      }
      if (mod === ICONS_SPEC) {
        putSpec(iconSpecs, { imported, local, typeOnly });
        continue;
      }

      hasRootImport = true;
      if (PROTECTED_ROOT_EXPORTS.has(imported)) {
        if (isReferencedInBody(local)) putSpec(rootSpecs, { imported, local, typeOnly });
        else movedImport = true;
        continue;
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
          continue;
        }
      }
      if (LEGACY_REMOVED_IMPORTS.has(imported)) {
        movedImport = true;
        if (isReferencedInBody(local)) {
          putSpec(rootSpecs, { imported, local, typeOnly });
        }
        continue;
      }
      if (imported === "ICONS") {
        if (isReferencedInBody(local)) putSpec(rootSpecs, { imported, local, typeOnly });
        else movedImport = true;
        continue;
      }
      if (surface.primitives.has(imported)) {
        movedImport = true;
        if (isReferencedInBody(local)) {
          putSpec(primSpecs, { imported, local, typeOnly });
        }
        continue;
      }
      if (surface.icons.has(imported)) {
        movedImport = true;
        if (isReferencedInBody(local)) {
          putSpec(iconSpecs, { imported, local, typeOnly });
        }
        continue;
      }
      putSpec(rootSpecs, { imported, local, typeOnly });
    }
  }

  if (!hasRootImport && !touchedJsx) return null;
  if (!touchedJsx && !movedImport) return null;

  for (const [imported, local] of addedPrimitives) {
    putSpec(primSpecs, { imported, local, typeOnly: false });
  }
  for (const [imported, local] of addedIcons) {
    putSpec(iconSpecs, { imported, local, typeOnly: false });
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

  const emittedImports = [
    formatImportLine(ROOT_SPEC, rootSpecs),
    formatImportLine(PRIMITIVES_SPEC, primSpecs),
    formatImportLine(ICONS_SPEC, iconSpecs),
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const allPatches = [...bodyPatches];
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
    allPatches.push({ start: 0, end: 0, text: `${emittedImports}\n` });
  }

  allPatches.sort((a, b) => b.start - a.start);
  let result = sourceText;
  for (const p of allPatches) {
    result = result.slice(0, p.start) + p.text + result.slice(p.end);
  }

  return result === sourceText ? null : result;
}

export interface MigrateWorkbenchUiOptions {
  /**
   * Invoked with the original source files once the staged migration has passed strict `tsc`,
   * immediately before writing the migrated `ui/*` files into `folder.dir`.
   */
  beforeWrite?: (originalFiles: RepoSourceFile[]) => Promise<void>;
  log?: (line: string) => void;
}

export interface MigratedWorkbenchUi {
  folder: WorkbenchFolder;
  changedFiles: string[];
}

async function writeAtomic(target: string, content: string): Promise<void> {
  const tmp = `${target}.${randomBytes(6).toString("hex")}${TMP_SUFFIX}`;
  await fs.writeFile(tmp, content, "utf8");
  await fs.rename(tmp, target);
}

/**
 * Automatically upgrades legacy `@prismshadow/penguin-ui` TSX pages in `folder` when `runtime`
 * provides `/primitives` and `/icons` and the migrated pages pass `compileWorkbenchUi`.
 * Returns `null` when no migration is needed or when pre-flight compilation rejects the rewrite.
 */
export async function migrateWorkbenchUi(
  ts: TypeScript,
  folder: WorkbenchFolder,
  runtime: UiRuntime,
  opts: MigrateWorkbenchUiOptions = {},
): Promise<MigratedWorkbenchUi | null> {
  const surface = runtimeSurface(ts, runtime);
  if (surface === null) return null;

  const uiRoots = folder.files.filter(
    (f) => f.startsWith(`${UI_DIR}/`) && SOURCE.test(f) && !DECLARATION.test(f),
  );
  if (uiRoots.length === 0) return null;

  const updates = new Map<string, string>();
  for (const rel of uiRoots) {
    let raw: string;
    try {
      raw = await fs.readFile(path.join(folder.dir, rel), "utf8");
    } catch {
      return null;
    }
    const transformed = transformWorkbenchUiSource(ts, raw, rel, surface);
    if (transformed !== null) updates.set(rel, transformed);
  }
  if (updates.size === 0) return null;

  // Stage outside `folder.dir` so folder watchers never fire on the pre-flight compile check.
  const stageDir = `${folder.dir}.migrate-ui.${process.pid}.${randomBytes(4).toString("hex")}${TMP_SUFFIX}`;
  try {
    for (const rel of folder.files) {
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

  // Ensure the folder did not change on disk while we were checking the staged migration.
  const originalFiles = await readLoadedSource(folder);
  if (originalFiles === null) return null;

  await opts.beforeWrite?.(originalFiles);

  const changedFiles = [...updates.keys()].sort();
  for (const rel of changedFiles) {
    await writeAtomic(path.join(folder.dir, rel), updates.get(rel)!);
  }

  const nextFolder = await readFolder(folder.dir, folder.id);
  if (nextFolder === null) return null;
  opts.log?.(
    `migrated ${changedFiles.length} legacy UI file(s) (${changedFiles.join(", ")}) -> @${nextFolder.revision}`,
  );
  return { folder: nextFolder, changedFiles };
}
