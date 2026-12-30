/**
 * Guard: the settings commit model — a switch commits when flipped, a typed form commits on
 * Save, and leaving a form with unsaved edits asks first — holds in the source.
 *
 * The JSX is parsed (TypeScript's parser, no types) rather than remembered, in three checks:
 *
 * 1. **A typed control never commits from its own handler.** On an `Input`, `Textarea`,
 *    `PasswordInput` or `TagInput` under `features/` or `components/` (and the project
 *    dialogs), an `onBlur` fails
 *    outright, and an `onChange` whose handler — the inline arrow, or the function of that name
 *    declared in the module — calls `api.*` or a function named `save*`, `persist*`, `write*`,
 *    `submit*`, `put*`, `post*`, `send*`, `commit*` or `onSave*` fails. An `onBlur` on any other
 *    element (a raw `<input>`, the box around an inline editor) fails when its handler calls one
 *    of those. Typing is a draft; only Save writes it.
 * 2. **A Save form registers with the unsaved-changes registry.** A module there that offers
 *    `S.common.save` or `S.common.create` also calls `useFormDraft`, `useCreateDraft` or
 *    `useUnsavedChanges`, so every way of leaving it can find it dirty.
 * 3. **A dialog that holds a form closes through the guard.** In a form module — a web `.tsx`
 *    that takes part in the model (those three, or `useGuardedClose` for a dialog shell whose
 *    pages hold the forms), found by the scan — every
 *    `<Modal>` and `<PagedDialog>` gets an `onClose` declared from `useGuardedClose(` — Esc, the
 *    ×, the scrim and Cancel all arrive there — and every kit `<Dialog>` an `onOpenChange` that
 *    is, or calls, such a close, unless `EXCUSED_DIALOGS` names its component with a reason. A
 *    `<FormDialog at={…}>` gets the whole form, so its `at` comes from a form's hook.
 * 4. **A page's save holds the dialog it sits in.** The Settings and Project settings dialogs
 *    cannot see their pages' saves, so a component that registers a form under one of their
 *    scopes (`SHELL_SCOPES`, named in its `useFormDraft` / `useUnsavedChanges` options) and offers
 *    `S.common.save` also calls `useSaving(…, <that scope>)`.
 *
 * A form's state may be a hook in a file of its own (`use-proxy-settings.ts`, `agent-forms.tsx`),
 * drawn by more than one page: a `use…` function of a library that registers with the model counts
 * for the pages that call it (checks 2 and 3), and holds its shell's close itself (check 4).
 *
 * A new settings form joins check 3 the moment it registers with the model.
 *
 * What the parser cannot follow is on the reviewer: a handler built in a variable, a Save
 * button that is a component of its own, a dialog in a module that takes no part in the model,
 * a scope passed down as a prop.
 */
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { appKeyOf, expectEveryRootScanned, scanSources, type SourceFile } from "./helpers/roots";

const SCAN = scanSources([".tsx", ".ts"]);

/**
 * How a scanned file is named in this guard's lists: its path under `packages/web/src/` for the
 * app's own, its repo path for a library web half's (`EXCUSED_DIALOGS` and `EXCUSED_FILES` name
 * both spellings, one per line).
 */
const appKey = (file: SourceFile) => appKeyOf(file.id);

/** [module, component, why its dialog closes without the guard]. */
const EXCUSED_DIALOGS: ReadonlyArray<readonly [string, string, string]> = [
  [
    "library/setting/src/web/own-theme-page.tsx",
    "NameDialog",
    "asks only what the theme is to be called: a close goes back to the page, which still holds the theme as unsaved",
  ],
  [
    "library/organization/src/web/company/employee-dialogs.tsx",
    "FormDialog",
    "the shared frame of the hire and edit dialogs: it closes through its onRequestClose prop, and every caller passes its useGuardedClose",
  ],
  [
    "library/auth/src/web/admin-users-page.tsx",
    "DeleteUserDialog",
    "a two-step confirmation with nothing typed",
  ],
  [
    "library/agent/src/web/agents/memory-add.tsx",
    "useMemoryAdd",
    "builds a chat prompt; writes no config",
  ],
  [
    "library/agent/src/web/agents/memory-import.tsx",
    "useMemoryImport",
    "picks an import mode; writes no config",
  ],
  [
    "library/organization/src/web/company/org-dialogs.tsx",
    "CreateOrganizationDialog",
    "its draft is kept in the browser on every keystroke and restored on reopen (spec 06), so a close loses nothing",
  ],
  [
    "library/model/src/web/models/model-oauth-dialog.tsx",
    "ModelOAuthDialog",
    "an authorization flow: closing abandons the flow, and its one code field is submitted by its own button",
  ],
];

/** [module, why its Save in a shell scope is never in flight]. */
const SAVED_AT_ONCE: ReadonlyArray<readonly [string, string]> = [
  [
    "library/setting/src/web/own-theme-page.tsx",
    "the Save writes to the browser's storage and is done, or refused, before the press returns; the account follows by itself",
  ],
];

/** Modules outside the model, each with the reason. */
const EXCUSED_FILES: ReadonlyArray<readonly [string, string]> = [
  [
    "library/session/src/web/chat/context-threshold.tsx",
    "the compaction threshold is a confirmation whose confirm is the Save; nothing is left behind",
  ],
  [
    "features/chat/workspace-browser.tsx",
    "the Workspace file editor keeps its own guard and its file-naming discard prompt",
  ],
  [
    "library/agent/src/web/agents/api-keys.tsx",
    "a new key's name, which the tab around it registers",
  ],
  [
    "library/model/src/web/models/model-dialog-confirms.tsx",
    "the model dialog's question before a save; the dialog registers the form",
  ],
  [
    "library/messaging/src/web/messaging-binding-editor.tsx",
    "the first connection's button in the remote control panel and dialog, which register the whole form themselves",
  ],
];

const TYPED = new Set(["Input", "Textarea", "PasswordInput", "TagInput"]);
const COMMITS = /^(?:save|persist|write|submit|put|post|send|commit|onSave|onSubmit|onCommit)/;

/**
 * The files the checks read: everything under features/ and components/ (the account dialogs
 * among the latter), and the library web halves the app compiles in (the project dialogs and
 * the model pages among them — a move must not take a form out of the guard's reach).
 */
const inReach = (file: SourceFile) =>
  file.rel.endsWith(".tsx") &&
  ((file.root === "web" &&
    (file.rel.startsWith("features/") || file.rel.startsWith("components/"))) ||
    file.root.startsWith("library:"));

/** Each file is parsed once, however many checks read it. */
const parsed = new WeakMap<SourceFile, ts.SourceFile>();
const parse = (file: SourceFile): ts.SourceFile => {
  let sf = parsed.get(file);
  if (sf === undefined) {
    sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    parsed.set(file, sf);
  }
  return sf;
};

/** Whether the text names a Save the checks read (`S.common.save`), or a Create too. */
const mentionsSave = (file: SourceFile, create = false) =>
  file.text.includes("S.common.save") || (create && file.text.includes("S.common.create"));

const lineOf = (sf: ts.SourceFile, node: ts.Node) =>
  sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

function visit(node: ts.Node, fn: (node: ts.Node) => void): void {
  fn(node);
  ts.forEachChild(node, (child) => visit(child, fn));
}

const jsxTag = (node: ts.Node): string | null =>
  ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node) ? node.tagName.getText() : null;

function attribute(node: ts.Node, name: string): ts.JsxAttribute | undefined {
  const attrs = (node as ts.JsxSelfClosingElement | ts.JsxOpeningElement).attributes.properties;
  return attrs.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name);
}

const attributeValue = (attr: ts.JsxAttribute | undefined): ts.Expression | undefined =>
  attr?.initializer !== undefined && ts.isJsxExpression(attr.initializer)
    ? attr.initializer.expression
    : undefined;

/** The body a handler expression runs: an inline function's, or the named module-level one's. */
function handlerBody(sf: ts.SourceFile, expr: ts.Expression): ts.Node | undefined {
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return expr.body;
  if (!ts.isIdentifier(expr)) return undefined;
  let found: ts.Node | undefined;
  visit(sf, (node) => {
    if (found !== undefined) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === expr.text) found = node.body;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === expr.text &&
      node.initializer !== undefined &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      found = node.initializer.body;
    }
  });
  return found;
}

/** The calls in `body` that commit: `api.*` or a save-like name. */
function commitCalls(body: ts.Node): string[] {
  const calls: string[] = [];
  visit(body, (node) => {
    if (!ts.isCallExpression(node)) return;
    const callee = node.expression.getText();
    if (callee.startsWith("api.") || COMMITS.test(callee.slice(callee.lastIndexOf(".") + 1)))
      calls.push(callee);
  });
  return calls;
}

/** The commits the named handler attribute of `node` makes. */
function commitsFrom(sf: ts.SourceFile, node: ts.Node, name: string): string[] {
  const handler = attributeValue(attribute(node, name));
  const body = handler === undefined ? undefined : handlerBody(sf, handler);
  return body === undefined ? [] : commitCalls(body);
}

/** Check 1: "file:line what" for every typed control that commits from its own handler. */
function handlerCommits(file: SourceFile): string[] {
  // Every finding is an onBlur or an onChange: a file that spells neither has none.
  if (!file.text.includes("onBlur") && !file.text.includes("onChange")) return [];
  const sf = parse(file);
  const found: string[] = [];
  visit(sf, (node) => {
    const tag = jsxTag(node);
    if (tag === null) return;
    const at = `${file.rel}:${lineOf(sf, node)} <${tag}`;
    if (TYPED.has(tag)) {
      if (attribute(node, "onBlur") !== undefined) found.push(`${at} onBlur>`);
      for (const call of commitsFrom(sf, node, "onChange")) {
        found.push(`${at} onChange> calls ${call}`);
      }
      return;
    }
    for (const call of commitsFrom(sf, node, "onBlur")) found.push(`${at} onBlur> calls ${call}`);
  });
  return found;
}

const callsAny = (sf: ts.SourceFile, names: ReadonlySet<string>): boolean => {
  let hit = false;
  visit(sf, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      if (names.has(node.expression.text)) hit = true;
    }
  });
  return hit;
};

const REGISTERS = new Set(["useFormDraft", "useCreateDraft", "useUnsavedChanges"]);
const TAKES_PART = new Set([...REGISTERS, "useGuardedClose"]);

/** The scopes of the dialogs whose pages save on their own: Settings, and Project settings. */
const SHELL_SCOPES = new Set(["SETTINGS_SCOPE", "PROJECT_SETTINGS_SCOPE"]);

const hookName = (node: ts.Node): string | null =>
  ts.isFunctionDeclaration(node) && node.name?.text.startsWith("use") ? node.name.text : null;

/** Hooks in files of their own that register a form, by name; the pages that call them draw its Save. */
const FORM_HOOK_FILES: readonly SourceFile[] = SCAN.files.filter(
  (f) =>
    f.root.startsWith("library:") && [...REGISTERS].some((hook) => f.text.includes(`${hook}(`)),
);
const FORM_HOOKS: ReadonlySet<string> = new Set(
  FORM_HOOK_FILES.flatMap((file) => {
    const names: string[] = [];
    visit(parse(file), (node) => {
      const name = hookName(node);
      if (name === null) return;
      visit(node, (inner) => {
        if (ts.isCallExpression(inner) && REGISTERS.has(inner.expression.getText())) {
          names.push(name);
        }
      });
    });
    return names;
  }),
);

/** The web modules taking part in the model, keyed by {@link appKey}; check 3 runs on each. */
const FORM_MODULES: readonly SourceFile[] = SCAN.files.filter(
  (f) =>
    inReach(f) &&
    !EXCUSED_FILES.some(([key]) => key === appKey(f)) &&
    [...TAKES_PART, ...FORM_HOOKS].some((hook) => f.text.includes(`${hook}(`)) &&
    (callsAny(parse(f), TAKES_PART) || callsAny(parse(f), FORM_HOOKS)),
);

/** Check 2's trigger: the module offers Save or Create. */
function offersSave(sf: ts.SourceFile): boolean {
  let hit = false;
  visit(sf, (node) => {
    if (ts.isPropertyAccessExpression(node)) {
      const text = node.getText();
      if (text === "S.common.save" || text === "S.common.create") hit = true;
    }
  });
  return hit;
}

/** Check 3: "file:line <Tag> in Component" for every dialog that closes around the guard. */
function unguardedDialogs(file: SourceFile): string[] {
  const sf = parse(file);
  const guarded = new Set<string>();
  const forms = new Set<string>();
  visit(sf, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer)
    ) {
      const callee = node.initializer.expression.getText();
      if (callee === "useGuardedClose") guarded.add(node.name.text);
      if (FORM_HOOKS.has(callee)) forms.add(node.name.text);
    }
  });
  const componentOf = (node: ts.Node): string => {
    for (let n: ts.Node | undefined = node.parent; n !== undefined; n = n.parent) {
      if (ts.isFunctionDeclaration(n) && n.name !== undefined) return n.name.text;
    }
    return "(module)";
  };
  /** Whether a kit dialog's `onOpenChange` reaches a guarded close: named, or called in its body. */
  const closesGuarded = (expr: ts.Expression | undefined): boolean => {
    if (expr === undefined) return false;
    if (ts.isIdentifier(expr)) return guarded.has(expr.text);
    const body = handlerBody(sf, expr);
    if (body === undefined) return false;
    let hit = false;
    visit(body, (inner) => {
      if (ts.isIdentifier(inner) && guarded.has(inner.text)) hit = true;
    });
    return hit;
  };
  const found: string[] = [];
  visit(sf, (node) => {
    const tag = jsxTag(node);
    const at = tag === "FormDialog" ? attribute(node, "at") : undefined;
    if (tag !== "Modal" && tag !== "PagedDialog" && tag !== "Dialog" && at === undefined) return;
    const component = componentOf(node);
    if (EXCUSED_DIALOGS.some(([f, c]) => f === appKey(file) && c === component)) return;
    if (at !== undefined) {
      const form = attributeValue(at);
      if (form !== undefined && ts.isIdentifier(form) && forms.has(form.text)) return;
    } else if (tag === "Dialog") {
      // The kit's dialog (Base UI) reports every way of leaving through `onOpenChange`.
      if (closesGuarded(attributeValue(attribute(node, "onOpenChange")))) return;
    } else {
      const onClose = attributeValue(attribute(node, "onClose"));
      if (onClose !== undefined && ts.isIdentifier(onClose) && guarded.has(onClose.text)) return;
    }
    found.push(`${appKey(file)}:${lineOf(sf, node)} <${tag}> in ${component}`);
  });
  return found;
}

/** The shell scope a registering call names in its options (`{ scope: SETTINGS_SCOPE }`). */
function shellScopeOf(call: ts.CallExpression): string | null {
  const options = call.arguments[1];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return null;
  for (const property of options.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      property.name.getText() === "scope" &&
      ts.isIdentifier(property.initializer) &&
      SHELL_SCOPES.has(property.initializer.text)
    ) {
      return property.initializer.text;
    }
  }
  return null;
}

/**
 * Check 4: each component that saves a form in a shell scope, and whether it holds the close. A
 * form's hook (`hook`) offers its Save through the pages that call it.
 */
function shellScopeSaves(file: SourceFile, hook = false): Array<{ where: string; held: boolean }> {
  if (!hook && !mentionsSave(file)) return [];
  const sf = parse(file);
  const found: Array<{ where: string; held: boolean }> = [];
  visit(sf, (node) => {
    if (!ts.isFunctionDeclaration(node) || node.body === undefined) return;
    if (hook && hookName(node) === null) return;
    const scopes = new Set<string>();
    const holds = new Set<string>();
    let offers = hook;
    visit(node.body, (inner) => {
      if (ts.isCallExpression(inner)) {
        const callee = inner.expression.getText();
        const scope = REGISTERS.has(callee) ? shellScopeOf(inner) : null;
        if (scope !== null) scopes.add(scope);
        const held = inner.arguments[1];
        if (callee === "useSaving" && held !== undefined && ts.isIdentifier(held)) {
          holds.add(held.text);
        }
      }
      if (ts.isPropertyAccessExpression(inner) && inner.getText() === "S.common.save") {
        offers = true;
      }
    });
    if (!offers) return;
    const at = `${file.rel}:${lineOf(sf, node)} ${node.name?.text ?? "(anonymous)"}`;
    for (const scope of scopes) found.push({ where: `${at} in ${scope}`, held: holds.has(scope) });
  });
  return found;
}

const listed = (list: ReadonlyArray<readonly [string, ...unknown[]]>, key: string) =>
  list.some(([f]) => f === key);

describe("the settings commit model in the source", () => {
  it("scans every source root", () => {
    expectEveryRootScanned(SCAN);
  });

  it("never commits typed input from the control's own handler", () => {
    const found = SCAN.files
      .filter(inReach)
      .filter((f) => !listed(EXCUSED_FILES, appKey(f)))
      .flatMap(handlerCommits);
    expect(found).toEqual([]);
  });

  it("registers every form that offers Save or Create", () => {
    const found = SCAN.files
      .filter(inReach)
      .filter((f) => !listed(EXCUSED_FILES, appKey(f)))
      .filter((f) => {
        if (!mentionsSave(f, true)) return false;
        const sf = parse(f);
        return offersSave(sf) && !callsAny(sf, REGISTERS) && !callsAny(sf, FORM_HOOKS);
      })
      .map(appKey);
    expect(found).toEqual([]);
  });

  it("closes every dialog of a form module through the guard", () => {
    // The form modules are found: a renamed hook must not turn this check into a no-op.
    expect(FORM_MODULES.length).toBeGreaterThan(0);
    expect([...FORM_HOOKS]).toContain("useDialogForm");
    const found = FORM_MODULES.flatMap((file) => unguardedDialogs(file));
    expect(found).toEqual([]);
  });

  it("holds the leave of Settings and the close of Project settings while a page's Save is in flight", () => {
    const saves = SCAN.files
      .filter(inReach)
      .filter((file) => !listed(SAVED_AT_ONCE, appKey(file)))
      .flatMap((file) => shellScopeSaves(file))
      .concat(FORM_HOOK_FILES.flatMap((file) => shellScopeSaves(file, true)));
    // The pages exist and are found: a renamed scope must not turn this check into a no-op.
    expect(saves.length).toBeGreaterThan(0);
    expect(saves.filter((s) => !s.held).map((s) => s.where)).toEqual([]);
  });
});
