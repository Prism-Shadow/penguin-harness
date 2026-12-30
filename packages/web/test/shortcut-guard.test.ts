/**
 * No surface reads modifier keys itself. A shortcut is a chord in the registry, matched by
 * lib/shortcuts/ against the user's keymap with the platform's modifier mapping; a hand-written
 * `event.ctrlKey` check is a binding the settings page cannot see, and one that is wrong on a
 * Mac. This scans the web source for `.ctrlKey` and `.metaKey` reads and allows them only under
 * src/lib/shortcuts/, plus the few files named below. (`shiftKey` and `altKey` are not scanned:
 * fixed interaction keys legitimately read them — Shift+Enter, Shift+F10, Shift-multiplied
 * arrows.)
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_SRC = fileURLToPath(new URL("../src", import.meta.url));
const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const ALLOWED_DIR = "lib/shortcuts";

/**
 * Files that read the modifiers for something other than a chord of their own, and are
 * therefore excused: the Workspace picker's fixed file-browser keys (Finder's ⌘↑ / ⌘[ / ⌘],
 * Explorer's Alt+←) and its type-to-select, the model picker's Alt+digit group jump and its
 * type-to-focus (both "is this a bare key" tests), the App Center's type-to-search (the same
 * bare-key test, so a shortcut typed over the grid is not taken for a search), the conversation's
 * right-click menu, which knows a Mac's Control-click by the key held in it, and the workbench
 * frame's key forwarding, which copies an event to re-raise it on the app's window, and the
 * document reader's own find key, for a caller that names none: every page of the app gives it the
 * keymap's (lib/reader-find.ts).
 * The font list opens where a letter is typed on it (the same bare-key test). None is an app
 * command a user would rebind. A new entry here needs a reason of the same kind.
 */
const EXCUSED_FILES = new Set([
  "library/session/src/web/chat/stream-selection-menu.tsx",
  "library/workspace/src/web/workspace-finder-model.ts",
  "library/model/src/web/model-picker/model-picker-logic.ts",
  "library/model/src/web/model-picker/model-picker-panel.tsx",
  "library/workbench/src/web/app-center/type-to-search.ts",
  "lib/reading/markdown-reader.ts",
  "library/setting/src/web/font-dialog.tsx",
  "lib/workbench-theme.ts",
]);

/**
 * The roots the guard scans: the app's own `src/`, and each library domain's web half the app
 * compiles in — a moved file must keep its coverage, and the exceptions below name both
 * spellings (src-relative for the app's own, repo-relative for a library web half's).
 */
const SCAN_ROOTS: ReadonlyArray<readonly [root: string, base: string]> = [
  [WEB_SRC, ""],
  ...fs
    .readdirSync(path.join(REPO_ROOT, "library"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => fs.existsSync(path.join(REPO_ROOT, "library", entry.name, "src", "web")))
    .map(
      (entry) =>
        [
          path.join(REPO_ROOT, "library", entry.name, "src", "web"),
          `library/${entry.name}/src/web/`,
        ] as const,
    ),
];

/** Every `.ctrlKey` / `.metaKey` read outside a comment, as `file:line`. */
function modifierReads(): { allowed: string[]; elsewhere: string[] } {
  const allowed: string[] = [];
  const elsewhere: string[] = [];
  const walk = (root: string, dir: string, base: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(root, full, base);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name)) continue;
      const rel = path.relative(root, full).replaceAll(path.sep, "/");
      const key = `${base}${rel}`;
      if (EXCUSED_FILES.has(key)) continue;
      const code = fs
        .readFileSync(full, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
        .replace(
          /(^|[^:])\/\/[^\n]*/g,
          (m, lead: string) => lead + " ".repeat(m.length - lead.length),
        );
      code.split("\n").forEach((line, i) => {
        if (!/\.(ctrlKey|metaKey)\b/.test(line)) return;
        // The app's shortcut library is the one place a read belongs; nothing else is.
        const inShortcuts = rel.startsWith(ALLOWED_DIR);
        (inShortcuts ? allowed : elsewhere).push(`${key}:${i + 1}`);
      });
    }
  };
  for (const [root, base] of SCAN_ROOTS) walk(root, root, base);
  return { allowed, elsewhere };
}

describe("modifier-key reads", () => {
  const reads = modifierReads();

  it("happen only under src/lib/shortcuts/", () => {
    expect(
      reads.elsewhere,
      "Match the event against the keymap (lib/shortcuts/match.ts) instead of reading ctrlKey / metaKey; a hand-written check is a shortcut the settings page cannot rebind.",
    ).toEqual([]);
  });

  it("are still found where they belong, so the scan is not vacuous", () => {
    expect(reads.allowed.length).toBeGreaterThan(0);
  });
});
