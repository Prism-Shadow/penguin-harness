/**
 * A toggle explains itself behind its "?" (owner, 2026-12-16): what a switch or a checkbox means,
 * what it affects and when it applies is never a line on screen under its name. A toggle has no
 * value to type, so it has no format to keep visible; the one line a toggle row may show is its
 * current condition (why it is held, what it is using now, a caution).
 *
 * The shared rows make that the only shape on offer: `ToggleRow` and `MenuToggleRow` take the
 * explanation as `info` (the "?") and have no description slot; `SettingRow` takes `info` too.
 * What this guard holds is the way around them — a switch or a checkbox set by hand beside its
 * name and a line of prose, which is how the composer's "Upload original images" row shipped its
 * paragraph. It parses the real JSX with the TypeScript parser rather than matching text, since
 * "this switch has words beside it" is a question about the tree around the element.
 *
 * - Given a switch set by hand beside its name (inside a `<label>`, or among other elements in
 *   its row), outside the shared toggle rows, it is reported unless its file lists it below with
 *   the reason it is not a ToggleRow.
 * - Given a settings row with a visible description or hint that holds a switch or a checkbox,
 *   it is reported: that row explains itself behind its "?".
 * - Given a checkbox with a visible hint, it is reported unless its file lists it: a dialog
 *   body's consequence line (the dialog is the disclosure) or a question's own words.
 * - Given a bare switch named by `aria-label` in a table cell or a list row, or a shared toggle
 *   row with its "?", nothing is reported.
 */
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { scanSourceRoots } from "../../ui/src/testing/source-roots";
import { expectEveryRootScanned, expectSingleHome, REPO_ROOT, SOURCE_ROOTS } from "./helpers/roots";

/** The app's roots, plus the gallery: its boards are where the shared rows are learned from. */
const SCAN = scanSourceRoots(
  {
    ...SOURCE_ROOTS,
    gallery: fileURLToPath(new URL("../../ui-gallery/src", import.meta.url)),
  },
  { repoRoot: REPO_ROOT, extensions: [".tsx"] },
);

/** The shared toggle rows: the one place a switch is set beside its name by design. */
const TOGGLE_ROW_HOMES = new Set([
  "packages/ui/src/components/forms/toggle-row/toggle-row.tsx",
  "packages/ui/src/components/chat/menu-select/menu-toggle-row.tsx",
  // The rewrite's Settings toggle row (SwitchField): its label with the "?" (`info`), the switch.
  "library/setting/src/web/settings-kit.tsx",
  // The browser plugin's copy of that row (SwitchRow), which a plugin cannot import: on the
  // Settings route a row's meaning is its description under the name (owner, 2026-12-22).
  "plugins/browser-automation/src/web/browser-kit.tsx",
]);

/**
 * Switches set by hand beside their names, by file: one reason per switch. Each says why the row
 * is not a ToggleRow, and none of them puts an explanation on screen. A new hand-set switch is a
 * ToggleRow / MenuToggleRow, or earns a line here in review.
 */
const TITLED_BY_HAND: Readonly<Record<string, readonly string[]>> = {
  "library/agent/src/web/agents/agent-settings-page.tsx": [
    "a tool's call-description switch in its table cell; the column name repeats beside it only where the table stacks on a phone",
  ],
  "library/session/src/web/schedules/schedule-form-modal.tsx": [
    "the task form's Enabled switch: a name only, in the form's field style",
  ],
  "library/messaging/src/web/messaging-binding-editor.tsx": [
    "a delivery switch in the binding form's field style: FieldLabel, its '?', the switch",
    "the binding's Enabled switch in the status line; the line under it is the gate's reason",
  ],
  "library/model/src/web/models/models-page.tsx": [
    "Vision in the model dialog's two-up capability row; the off line names what it uses now",
    "Fast mode in the same row: FieldLabel and its '?' beside the switch",
  ],
  "library/organization/src/web/company/calendar-page.tsx": [
    "the event form's Enabled switch: a name only, in the form's field style",
  ],
  "library/organization/src/web/company/tickets-page.tsx": [
    "a toolbar filter (blocked only) beside the search box: a name only",
  ],
  "packages/ui/src/components/content/a2ui/form-fields.tsx": [
    "a form an Agent asks the user to fill: the hint is the Agent's own words to the user",
  ],
  "packages/ui-gallery/src/library/boards/pickers.tsx": [
    "the Switch board: a bare switch with a name",
    "the Switch board: a bare switch with a name, off",
  ],
};

/** Checkboxes with a visible hint, by file: one reason per box. */
const HINTED_CHECKBOXES: Readonly<Record<string, readonly string[]>> = {
  "library/plugin/src/web/plugin-card.tsx": [
    "the uninstall dialog's 'also remove from the library' box: what it deletes",
  ],
  "library/machine/src/web/machines-page.tsx": [
    "the uninstall confirmation's 'remove data' box: the folder it deletes",
  ],
  "library/organization/src/web/company/org-dialogs.tsx": [
    "the delete dialog's box: the plan of what goes with it",
  ],
  "packages/ui/src/components/forms/choice-group/choice-group.tsx": [
    "an option of a question the user answers: the option's own words",
  ],
  "packages/ui/src/components/content/a2ui/form-fields.tsx": [
    "a form an Agent asks the user to fill: the hint is the Agent's own words to the user",
  ],
  "packages/ui-gallery/src/library/boards/inputs.tsx": [
    "the Checkbox board: the slot a dialog's consequence line uses",
  ],
};

/** Toggles: what a row that describes itself must not hold. */
const TOGGLES = new Set(["Switch", "Checkbox", "ToggleRow", "MenuToggleRow"]);

/** Components whose job is a title (a toggle beside one is named, not bare). */
const TITLE_ELEMENTS = new Set(["FieldLabel", "FieldLegend", "Text"]);

/** Rows that put a line of their own under the title, and the attribute that holds it. */
const DESCRIBED_ROWS: Readonly<Record<string, string>> = {
  SettingRow: "description",
  PrefRow: "hint",
};

type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement;

const jsxTag = (node: ts.Node): string | null => {
  if (ts.isJsxSelfClosingElement(node)) return node.tagName.getText();
  if (ts.isJsxElement(node)) return node.openingElement.tagName.getText();
  return null;
};

const attributesOf = (node: JsxNode): ts.JsxAttributes =>
  ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes;

const hasAttribute = (node: JsxNode, name: string): boolean =>
  attributesOf(node).properties.some(
    (prop) => ts.isJsxAttribute(prop) && prop.name.getText() === name,
  );

/**
 * The JSX child slot this node occupies, and the element holding it: through a conditional
 * wrapper (`{isOwner && <Switch …/>}`), the outermost node whose parent is the element.
 */
function slotIn(node: ts.Node): { host: ts.JsxElement | ts.JsxFragment; slot: ts.Node } | null {
  let slot: ts.Node = node;
  while (slot.parent !== undefined) {
    const host = slot.parent;
    if (ts.isJsxElement(host) || ts.isJsxFragment(host)) return { host, slot };
    // A switch handed to a variable or a prop is placed by whoever renders it.
    if (ts.isJsxAttribute(host) || ts.isVariableDeclaration(host) || ts.isReturnStatement(host)) {
      return null;
    }
    slot = host;
  }
  return null;
}

/**
 * Does this sibling put words on screen beside the toggle? Text, an interpolated value, a plain
 * element (a `<span>` holding a name) and a title component do; another control does not — a
 * row's menu button beside its switch leaves the switch bare.
 */
function rendersWords(node: ts.Node): boolean {
  if (ts.isJsxText(node)) return node.text.trim() !== "";
  if (ts.isJsxExpression(node)) {
    if (node.expression === undefined) return false;
    // `{cond && <RowMenu/>}` is the element it renders, not words.
    const inner = innermostJsx(node.expression);
    return inner === null || rendersWords(inner);
  }
  const tag = jsxTag(node);
  if (tag === null) return false;
  return /^[a-z]/.test(tag) || TITLE_ELEMENTS.has(tag);
}

/** The JSX a `cond && <X/>` or `cond ? <X/> : null` expression renders, when it is one element. */
function innermostJsx(expression: ts.Expression): ts.Node | null {
  let e: ts.Expression = expression;
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return innermostJsx(e.right);
  }
  if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e) || ts.isJsxFragment(e)) return e;
  return null;
}

/** Is this switch set beside its name: inside a `<label>`, or among words in its row? */
function titled(node: JsxNode): boolean {
  for (let up: ts.Node | undefined = node.parent; up !== undefined; up = up.parent) {
    if (jsxTag(up) === "label") return true;
  }
  const here = slotIn(node);
  if (here === null) return false;
  return here.host.children.some((child) => child !== here.slot && rendersWords(child));
}

/** Every toggle held by a JSX element (its children, not its attributes). */
function holdsToggle(node: ts.JsxElement): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (found) return;
    if (ts.isJsxAttributes(child)) return;
    const tag = jsxTag(child);
    if (tag !== null && TOGGLES.has(tag)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  for (const child of node.children) visit(child);
  return found;
}

interface Finding {
  /** `file:line` */
  at: string;
  file: string;
  rule: "titled-switch" | "described-row" | "hinted-checkbox";
}

function findIn(files: readonly { id: string; path: string; text: string }[]): Finding[] {
  const found: Finding[] = [];
  for (const file of files) {
    if (TOGGLE_ROW_HOMES.has(file.id)) continue;
    // The AST compares these tag spellings verbatim; a file naming none cannot have a hit.
    if (!/Switch|Checkbox|SettingRow|PrefRow/.test(file.text)) continue;
    const source = ts.createSourceFile(
      file.path,
      file.text,
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true,
      ts.ScriptKind.TSX,
    );
    const report = (node: ts.Node, rule: Finding["rule"]): void => {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      found.push({ at: `${file.id}:${line}`, file: file.id, rule });
    };
    const visit = (node: ts.Node): void => {
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = jsxTag(node);
        if (tag === "Switch" && titled(node)) report(node, "titled-switch");
        if (tag === "Checkbox" && hasAttribute(node, "hint")) report(node, "hinted-checkbox");
        const line = tag !== null ? DESCRIBED_ROWS[tag] : undefined;
        if (
          line !== undefined &&
          ts.isJsxElement(node) &&
          hasAttribute(node, line) &&
          holdsToggle(node)
        ) {
          report(node, "described-row");
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

/** The findings no list accounts for: a file over its listed count reports all of its sites. */
function unaccounted(found: readonly Finding[]): string[] {
  const over = (rule: Finding["rule"], allowed: Readonly<Record<string, readonly string[]>>) => {
    const byFile = new Map<string, Finding[]>();
    for (const f of found.filter((f) => f.rule === rule)) {
      byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
    }
    return [...byFile].flatMap(([file, sites]) =>
      sites.length > (allowed[file]?.length ?? 0) ? sites.map((s) => s.at) : [],
    );
  };
  return [
    ...over("titled-switch", TITLED_BY_HAND),
    ...over("hinted-checkbox", HINTED_CHECKBOXES),
    ...found.filter((f) => f.rule === "described-row").map((f) => f.at),
  ].sort();
}

describe("a toggle's explanation is behind its '?'", () => {
  it("scans every source root and the gallery, with the shared toggle rows in one place each", () => {
    expectEveryRootScanned(SCAN);
    for (const home of TOGGLE_ROW_HOMES) expectSingleHome(SCAN, home);
  });

  it("finds no switch or checkbox with a line of explanation set beside it by hand", () => {
    expect(
      unaccounted(findIn(SCAN.files)),
      "A toggle's meaning goes behind the '?' beside its name: use ToggleRow or MenuToggleRow " +
        "(`info`), or SettingRow's `info`. The line under a toggle is only its current state " +
        "(ToggleRow's `status`). A switch that truly cannot be a shared row is listed in " +
        "TITLED_BY_HAND (HINTED_CHECKBOXES for a checkbox) with its reason.",
    ).toEqual([]);
  });

  it("reports the shapes that put prose beside a toggle, and passes the bare and shared ones", () => {
    // Guards the guard: if the tree walk stopped seeing structure, the check above would pass
    // over the very row it was written for.
    const scan = (jsx: string): string[] =>
      unaccounted(findIn([{ id: "t.tsx", path: "t.tsx", text: `const x = ${jsx};` }]));
    // The composer's old row: the name and the switch, and the paragraph under them.
    expect(
      scan(
        '<label className="flex"><span><span>{S.chat.uploadOriginal}<Switch checked={on} /></span>' +
          "<span>{S.chat.uploadOriginalHint}</span></span></label>",
      ),
    ).toEqual(["t.tsx:1"]);
    // A name in a sibling element, and a name as text in the same element.
    expect(scan("<div><span>{label}</span><Switch checked={on} /></div>")).toEqual(["t.tsx:1"]);
    expect(scan("<div>{label}<Switch checked={on} /></div>")).toEqual(["t.tsx:1"]);
    // A settings row whose description stands under a switch, through a conditional.
    expect(
      scan(
        '<SettingRow title="t" description="d">{owner ? <Switch checked /> : null}</SettingRow>',
      ),
    ).toEqual(["t.tsx:1"]);
    // A checkbox with a hint, in a file no list names.
    expect(scan('<Checkbox checked label="l" hint="h" />')).toEqual(["t.tsx:1"]);
    // Bare: a cell, a list row with its menu, a switch handed to a variable; and the shared rows.
    expect(scan('<TableCell>{ok ? <Switch aria-label="n" checked /> : "-"}</TableCell>')).toEqual(
      [],
    );
    expect(scan("<li>{owner && (<><Switch checked /><RowMenu /></>)}</li>")).toEqual([]);
    expect(scan("<ToggleRow label={l} info={i} checked />")).toEqual([]);
    expect(scan('<SettingRow title="t" info="i"><Switch checked /></SettingRow>')).toEqual([]);
    expect(scan('<SettingRow title="t" description="d"><Button>Go</Button></SettingRow>')).toEqual(
      [],
    );
  });
});
