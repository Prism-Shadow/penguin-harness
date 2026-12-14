#!/usr/bin/env node
/**
 * P4 gate: a screen rewritten on the kit is written in the kit's own components, not fitted to
 * the old UI by hand. Scans every .tsx under packages/web/src, library/*\/src/web and
 * plugins/*\/src/web (or the files given as arguments), whether or not it imports the kit yet, and
 * fails on:
 *
 * - a raw interactive element where the kit has a component (<button>, <input>, <select>,
 *   <textarea>, <dialog>) or a hand-built widget role (option, listbox, menu, menuitem, dialog,
 *   tab, tablist, switch, checkbox, radio, tooltip, combobox);
 * - a kit-internal class (`pk-…`): the kit's look is reached through its components;
 * - a z-index number (`z-10`, `z-[…]`): overlays are the kit's;
 * - palette colours, `bg-white`/`bg-black` and `dark:` variants: colour comes from the kit's
 *   semantic tokens (`bg-muted`, `text-muted-foreground`, `border-border`…);
 * - an arbitrary font size (`text-[13px]`).
 *
 * A line that genuinely needs one says why on the line above: `// kit-native: <reason>`.
 *
 * A tag is matched wherever its name ends, the line's end included (`<button` with its attributes
 * on the lines below, as prettier writes it), and a JSX comment (`{/* … *\/}`) is skipped like any
 * other.
 *
 * Files still wholly on the UI package, never rewritten, are the known open items in
 * kit-native-legacy.txt: skipped, and listed on every run so the list stays in sight. A file
 * leaves the list when it is rewritten (the run says which entries already pass).
 *
 * Usage: node packages/web/scripts/check-kit-native.mjs [files…] [--all]
 *   With no files, checks the files changed against ui-rewrite's P4 base.
 *   --all checks every file in scope.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(new URL("../../..", import.meta.url).pathname);
const args = process.argv.slice(2);
const all = args.includes("--all");
let files = args.filter((a) => !a.startsWith("--")).map((f) => resolve(f));

if (files.length === 0) {
  const listed = all
    ? execFileSync("git", ["ls-files", "packages/web/src", "library", "plugins"], { cwd: root, encoding: "utf8" })
    : execFileSync(
        "git",
        ["diff", "--name-only", "b4fde291a", "--", "packages/web/src", "library", "plugins"],
        { cwd: root, encoding: "utf8" },
      );
  files = listed
    .split("\n")
    .filter((f) => f.endsWith(".tsx") && !f.includes("/test/") && !f.endsWith(".test.tsx"))
    .filter(
      (f) =>
        f.startsWith("packages/web/src/") || /^(library|plugins)\/[^/]+\/src\/web\//.test(f),
    )
    .map((f) => resolve(root, f))
    .filter(existsSync);
}

/** The legacy files: repo-relative paths, one per line; `#` starts a comment. */
const legacyFile = resolve(dirname(fileURLToPath(import.meta.url)), "kit-native-legacy.txt");
const legacy = new Set(
  readFileSync(legacyFile, "utf8")
    .split("\n")
    .map((l) => l.replace(/#.*/, "").trim())
    .filter(Boolean),
);

const RULES = [
  [/<(button|input|select|textarea|dialog)(?=[\s>/]|$)/, "raw <$1>: use the kit's component"],
  [
    /\brole=\{?["'`](option|listbox|menu|menuitem|menuitemradio|menuitemcheckbox|dialog|alertdialog|tab|tablist|switch|checkbox|radio|tooltip|combobox)["']/,
    'hand-built role="$1": use the kit\'s widget',
  ],
  [/["'`\s]pk-[a-z][a-z0-9-]*/, "kit-internal pk- class: use the kit component"],
  [/(?<![\w-])-?z-(\d+|\[)/, "z-index: overlays and layers are the kit's"],
  [
    /(?<![\w-])(?:[a-z-]+:)*(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|decoration|shadow)-(gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}/,
    "palette colour $1-$2-…: use a semantic token",
  ],
  [/(?<![\w-])(bg|text|border)-(white|black)(?![\w-])/, "$1-$2: use a semantic token"],
  // A class variant (`dark:bg-…`), not a `dark: boolean` in a type or a parameter list.
  [/(?<![\w-])dark:(?=[\w[!-])/, "dark: variant: the kit's tokens already switch"],
  [/(?<![\w-])text-\[(\d+(\.\d+)?|\.\d+)(px|rem|em)\]/, "arbitrary font size: use the kit's type scale"],
];

/** One file's problems: `[line number, message, line text]`. */
function problemsIn(src) {
  const found = [];
  const lines = src.split("\n");
  let inBlockComment = false;
  lines.forEach((line, i) => {
    const t = line.trim();
    if (inBlockComment) {
      if (t.includes("*/")) inBlockComment = false;
      return;
    }
    if ((t.startsWith("/*") || t.startsWith("{/*")) && !t.includes("*/")) {
      inBlockComment = true;
      return;
    }
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("{/*")) return;
    const prev = (lines[i - 1] ?? "").trim();
    if (/kit-native:/.test(prev) || /kit-native:/.test(line)) return;
    for (const [re, msg] of RULES) {
      const m = line.match(re);
      if (m) found.push([i + 1, msg.replace(/\$(\d)/g, (_, n) => m[Number(n)] ?? ""), t]);
    }
  });
  return found;
}

let problems = 0;
let checked = 0;
const skipped = [];
const legacyNowClean = [];
for (const file of files) {
  const id = relative(root, file);
  const found = problemsIn(readFileSync(file, "utf8"));
  if (legacy.has(id)) {
    skipped.push(id);
    if (found.length === 0) legacyNowClean.push(id);
    continue;
  }
  checked++;
  for (const [line, text, t] of found) {
    problems++;
    console.log(`${id}:${line}: ${text}\n    ${t.slice(0, 140)}`);
  }
}
if (skipped.length > 0) {
  console.log(`\nLegacy files skipped (open items, scripts/kit-native-legacy.txt): ${skipped.length}`);
  for (const id of skipped) console.log(`  ${id}`);
}
if (legacyNowClean.length > 0) {
  console.log(`\nThese legacy entries pass now; drop them from kit-native-legacy.txt:`);
  for (const id of legacyNowClean) console.log(`  ${id}`);
}
console.log(`\ncheck-kit-native: ${checked} files checked, ${problems} problem${problems === 1 ? "" : "s"}`);
process.exit(problems ? 1 : 0);
