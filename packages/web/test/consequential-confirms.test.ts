/**
 * Guard: a consequential action is reached only through its confirmation.
 *
 * Each entry names a module and the function in it that does the consequential thing — removes
 * a member, restores the default command rules, deletes a machine from the Project, stops a
 * machine's server, uninstalls the program from a machine or installs it there again, stops a
 * running process, clears an organization draft, deletes an
 * organization (and by default its Agents), syncs the model presets, revokes a paired Chrome,
 * deletes an archived conversation from its stub or the archive page. Every reference to that
 * function must sit inside a `ConfirmModal`'s `onConfirm`: directly, or in the body of a
 * function that `onConfirm` names. A button wired straight back to the action is one short line
 * in a long element and reads fine in review, so the JSX is parsed rather than remembered.
 */
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { appIdOf, expectEveryRootScanned, scanSources, sourceFile } from "./helpers/roots";

const SCAN = scanSources();

/**
 * [module under packages/web/src, the function only a confirmation may call], for the actions
 * no rendered scenario holds yet. An action leaves this list once a click scenario holds it
 * (confirm-first.test.ts, or the surface's own suite: agent-workbenches.test.ts for a restore),
 * and the list is meant to empty.
 */
const GUARDED: ReadonlyArray<readonly [string, string]> = [
  ["library/project/src/web/projects/project-dialogs/members-section.tsx", "doRemove"],
  [
    "library/project/src/web/projects/project-dialogs/security-policy-section.tsx",
    "restoreDefaults",
  ],
  ["library/machine/src/web/machines-page.tsx", "deleteMachine"],
  ["library/machine/src/web/machines-page.tsx", "stopServer"],
  ["library/machine/src/web/machines-page.tsx", "uninstall"],
  ["library/machine/src/web/machines-page.tsx", "reinstall"],
  ["library/session/src/web/chat/session/main-chat-dialogs.tsx", "onKillProcess"],
  ["library/organization/src/web/company/org-dialogs.tsx", "dropDraft"],
  ["library/organization/src/web/company/org-dialogs.tsx", "doDelete"],
  ["library/model/src/web/models/preset-sync.tsx", "runPresetSync"],
  ["plugins/browser-automation/src/web/browser-section.tsx", "revokeChrome"],
  ["library/session/src/web/chat/archived-session-stub.tsx", "remove"],
  ["library/setting/src/web/archived-sessions-section.tsx", "deletePending"],
];

const hasEnclosingAlertDialog = (node: ts.Node): boolean => {
  for (let anc = node.parent; anc !== undefined; anc = anc.parent) {
    if (ts.isJsxElement(anc) && anc.openingElement.tagName.getText() === "AlertDialog") {
      return true;
    }
  }
  return false;
};

const isOnConfirm = (node: ts.Node): node is ts.JsxAttribute => {
  if (!ts.isJsxAttribute(node)) return false;
  const name = node.name.getText();
  if (name === "onConfirm") return true;
  if (name !== "onClick") return false;
  const owner = node.parent?.parent;
  return (
    owner !== undefined &&
    (ts.isJsxOpeningElement(owner) || ts.isJsxSelfClosingElement(owner)) &&
    owner.tagName.getText() === "AlertDialogAction" &&
    hasEnclosingAlertDialog(owner)
  );
};

const isNonReferenceIdentifier = (node: ts.Identifier): boolean => {
  const p = node.parent;
  return (
    p !== undefined &&
    ((ts.isVariableDeclaration(p) && p.name === node) ||
      (ts.isFunctionDeclaration(p) && p.name === node) ||
      (ts.isParameter(p) && p.name === node) ||
      (ts.isPropertySignature(p) && p.name === node) ||
      (ts.isBindingElement(p) && p.name === node) ||
      (ts.isPropertyAccessExpression(p) && p.name === node) ||
      (ts.isPropertyAssignment(p) && p.name === node))
  );
};

const isDirectlyConfirmed = (node: ts.Node): boolean => {
  for (let n = node.parent; n !== undefined; n = n.parent) {
    if (isOnConfirm(n)) return true;
    // Stop if we hit a named declaration before reaching `isOnConfirm`; named wrappers are checked
    // via all of their own call/reference sites below.
    if (
      (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) ||
      (ts.isFunctionDeclaration(n) && n.name !== undefined)
    ) {
      return false;
    }
  }
  return false;
};

function enclosingWrapperDecl(
  node: ts.Node,
): { name: string; decl: ts.Node; scope: ts.Block | ts.SourceFile } | null {
  for (let n = node.parent; n !== undefined; n = n.parent) {
    if (isOnConfirm(n)) return null;
    if (
      (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) ||
      (ts.isFunctionDeclaration(n) && n.name !== undefined)
    ) {
      const name = ts.isVariableDeclaration(n) ? (n.name as ts.Identifier).text : n.name!.text;
      for (let anc = n.parent; anc !== undefined; anc = anc.parent) {
        if (ts.isBlock(anc) || ts.isSourceFile(anc)) {
          return { name, decl: n, scope: anc };
        }
      }
      return null;
    }
  }
  return null;
}

/**
 * The references to `action`: those outside a confirmation as "module:line", and how many sit
 * inside one — none at all means the entry names a function that was renamed or removed.
 * When `action` is wrapped in a local helper (`const confirmDelete = () => deleteMachine()`),
 * EVERY reference to that helper in its scope must also sit inside a confirmation.
 */
function referencesInText(
  file: string,
  text: string,
  action: string,
): { unguarded: string[]; confirmed: number } {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TSX,
  );
  const lineAt = (node: ts.Node) =>
    `${file}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;

  const unguardedSet = new Set<string>();
  let inside = 0;

  const inspectWrapperSites = (
    wrapperName: string,
    decl: ts.Node,
    scope: ts.Block | ts.SourceFile,
  ): { confirmedSites: number; unguardedSites: string[] } => {
    let confirmedSites = 0;
    const unguardedSites: string[] = [];
    const walkScope = (cur: ts.Node): void => {
      // Respect inner lexical shadowing of `wrapperName`.
      if (cur !== scope && ts.isFunctionLike(cur)) {
        if (cur.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === wrapperName)) {
          return;
        }
      }
      if (cur !== scope && ts.isBlock(cur)) {
        const shadows = cur.statements.some(
          (s) =>
            (ts.isFunctionDeclaration(s) && s.name?.text === wrapperName) ||
            (ts.isVariableStatement(s) &&
              s.declarationList.declarations.some(
                (d) => ts.isIdentifier(d.name) && d.name.text === wrapperName,
              )),
        );
        if (shadows) return;
      }
      if (
        ts.isIdentifier(cur) &&
        cur.text === wrapperName &&
        !isNonReferenceIdentifier(cur) &&
        cur.parent !== decl
      ) {
        if (isDirectlyConfirmed(cur)) confirmedSites += 1;
        else unguardedSites.push(lineAt(cur));
      }
      ts.forEachChild(cur, walkScope);
    };
    walkScope(scope);
    return { confirmedSites, unguardedSites };
  };

  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === action && !isNonReferenceIdentifier(node)) {
      if (isDirectlyConfirmed(node)) {
        inside += 1;
      } else {
        const wrapper = enclosingWrapperDecl(node);
        if (wrapper === null) {
          unguardedSet.add(lineAt(node));
        } else {
          const { confirmedSites, unguardedSites } = inspectWrapperSites(
            wrapper.name,
            wrapper.decl,
            wrapper.scope,
          );
          for (const site of unguardedSites) unguardedSet.add(site);
          if (confirmedSites > 0 && unguardedSites.length === 0) {
            inside += 1;
          } else if (confirmedSites === 0 && unguardedSites.length === 0) {
            unguardedSet.add(lineAt(node));
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { unguarded: [...unguardedSet], confirmed: inside };
}

function references(file: string, action: string): { unguarded: string[]; confirmed: number } {
  const src = sourceFile(SCAN, appIdOf(file));
  return referencesInText(file, src.text, action);
}

describe("consequential actions confirm first", () => {
  it("scans every source root", () => {
    expectEveryRootScanned(SCAN);
  });

  it.each(GUARDED)("%s calls %s only from an AlertDialog confirmation", (file, action) => {
    const { unguarded, confirmed } = references(file, action);
    expect(confirmed, `${file} no longer confirms ${action}`).toBeGreaterThan(0);
    expect(unguarded).toEqual([]);
  });

  it("rejects a standalone AlertDialogAction that is not enclosed in an AlertDialog", () => {
    const standalone = referencesInText(
      "fake.tsx",
      `const x = <AlertDialogAction onClick={deleteMachine}>Delete</AlertDialogAction>;`,
      "deleteMachine",
    );
    expect(standalone.confirmed).toBe(0);
    expect(standalone.unguarded).toEqual(["fake.tsx:1"]);

    const enclosed = referencesInText(
      "fake.tsx",
      `const x = <AlertDialog open={open}><AlertDialogContent title="Confirm"><AlertDialogAction onClick={deleteMachine}>Delete</AlertDialogAction></AlertDialogContent></AlertDialog>;`,
      "deleteMachine",
    );
    expect(enclosed.confirmed).toBe(1);
    expect(enclosed.unguarded).toEqual([]);

    // A wrapper passed to AlertDialogAction AND to an unguarded Button must flag the unguarded site.
    const dualSiteWrapper = referencesInText(
      "fake.tsx",
      [
        "function Page() {",
        "  const run = () => deleteMachine();",
        "  return <>",
        "    <Button onClick={run}>Bypass</Button>",
        '    <AlertDialog open={open}><AlertDialogContent title="Confirm"><AlertDialogAction onClick={run}>Delete</AlertDialogAction></AlertDialogContent></AlertDialog>',
        "  </>;",
        "}",
      ].join("\n"),
      "deleteMachine",
    );
    expect(dualSiteWrapper.unguarded).toEqual(["fake.tsx:4"]);
  });
});
