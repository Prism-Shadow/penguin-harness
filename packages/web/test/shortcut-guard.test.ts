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
import { libraryWebRoots, pluginWebRoots } from "../../ui/src/testing/source-roots";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
/** The app's own tree (the allowed dir is relative to it) and every web half the app compiles in. */
const SCAN_DIRS: ReadonlyArray<readonly [string, string]> = [
  ["src", fileURLToPath(new URL("../src", import.meta.url))],
  ...Object.entries(pluginWebRoots(REPO_ROOT)).map(([name, dir]) => [name, dir] as const),
  ...Object.entries(libraryWebRoots(REPO_ROOT)).map(([name, dir]) => [name, dir] as const),
];
const ALLOWED_DIR = "lib/shortcuts";

/**
 * Files that read the modifiers for something other than a chord of their own, and are
 * therefore excused: the Workspace picker's fixed file-browser keys (Finder's ⌘↑ / ⌘[ / ⌘],
 * Explorer's Alt+←) and its type-to-select, the model picker's Alt+digit group jump and its
 * type-to-focus (both "is this a bare key" tests), and the workbench frame's key forwarding,
 * which copies an event to re-raise it on the app's window. None is an app command a user
 * would rebind. A new entry here needs a reason of the same kind.
 */
const EXCUSED_FILES = new Set([
  "features/workspace/workspace-finder-model.ts",
  "features/model-picker/model-picker-logic.ts",
  "features/model-picker/model-picker-modal.tsx",
  "lib/workbench-theme.ts",
]);

/** Every `.ctrlKey` / `.metaKey` read outside a comment, as `file:line`. */
function modifierReads(): { allowed: string[]; elsewhere: string[] } {
  const allowed: string[] = [];
  const elsewhere: string[] = [];
  for (const [root, dir] of SCAN_DIRS) {
    walk(dir, root);
  }
  return { allowed, elsewhere };

  function walk(dir: string, root: string, base: string = dir): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, root, base);
        continue;
      }
      if (!/\.tsx?$/.test(entry.name)) continue;
      // rel names the file under its scan root, so the allowed dir and the excused
      // list keep reading as they do under the root, not under the walked directory.
      const rel = path.relative(base, full).replaceAll(path.sep, "/");
      const where =
        root === "src"
          ? `src/${rel}`
          : root.startsWith("library:")
            ? `${root.slice("library:".length)}/src/web/${rel}`
            : `${root.slice("plugin:".length)}/src/web/${rel}`;
      if (root === "src" && EXCUSED_FILES.has(rel)) continue;
      const code = fs
        .readFileSync(full, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
        .replace(
          /(^|[^:])\/\/[^\n]*/g,
          (m, lead: string) => lead + " ".repeat(m.length - lead.length),
        );
      code.split("\n").forEach((line, i) => {
        if (!/\.(ctrlKey|metaKey)\b/.test(line)) return;
        // A library web half's own shortcut machinery (its lib/shortcuts/) reads the
        // modifiers by the same right the app's lib/shortcuts/ does.
        const inShortcutsDir = rel.startsWith(`${ALLOWED_DIR}/`);
        (inShortcutsDir ? allowed : elsewhere).push(`${where}:${i + 1}`);
      });
    }
  }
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
