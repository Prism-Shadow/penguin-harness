#!/usr/bin/env node
/**
 * P4 gate: a screen rewritten on the kit is written in the kit's own components, not fitted to
 * the old UI by hand. Scans every .tsx under packages/web/src, library/*\/src/web and
 * plugins/*\/src/web that imports
 * from @prismshadow/penguin-kit (or the files given as arguments) and fails on:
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
 * Usage: node packages/web/scripts/check-kit-native.mjs [files…] [--all]
 *   With no files, checks the kit-importing files changed against ui-rewrite's P4 base.
 *   --all checks every kit-importing file.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve, relative } from "node:path";

const root = resolve(new URL("../../..", import.meta.url).pathname);
const args = process.argv.slice(2);
const all = args.includes("--all");
let files = args.filter((a) => !a.startsWith("--")).map((f) => resolve(f));

if (files.length === 0) {
  const listed = all
    ? execFileSync("git", ["ls-files", "packages/web/src", "library", "plugins"], { cwd: root, encoding: "utf8" })
    : execFileSync("git", ["diff", "--name-only", "b4fde291a", "--", "packages/web/src", "library", "plugins"], {
        cwd: root,
        encoding: "utf8",
      });
  files = listed
    .split("\n")
    .filter((f) => f.endsWith(".tsx") && !f.includes("/test/") && !f.endsWith(".test.tsx"))
    .filter((f) => f.startsWith("packages/web/src/") || /^(library|plugins)\/[^/]+\/src\/web\//.test(f))
    .map((f) => resolve(root, f))
    .filter(existsSync);
}

const RULES = [
  [/<(button|input|select|textarea|dialog)[\s>]/, "raw <$1>: use the kit's component"],
  [
    /\brole=["'](option|listbox|menu|menuitem|menuitemradio|menuitemcheckbox|dialog|alertdialog|tab|tablist|switch|checkbox|radio|tooltip|combobox)["']/,
    'hand-built role="$1": use the kit\'s widget',
  ],
  [/["'`\s]pk-[a-z][a-z0-9-]*/, "kit-internal pk- class: use the kit component"],
  [/(?<![\w-])-?z-(\d+|\[)/, "z-index: overlays and layers are the kit's"],
  [
    /(?<![\w-])(?:[a-z-]+:)*(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|decoration|shadow)-(gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}/,
    "palette colour $1-$2-…: use a semantic token",
  ],
  [/(?<![\w-])(bg|text|border)-(white|black)(?![\w-])/, "$1-$2: use a semantic token"],
  [/(?<![\w-])dark:/, "dark: variant: the kit's tokens already switch"],
  [/(?<![\w-])text-\[\d+(\.\d+)?(px|rem)\]/, "arbitrary font size: use the kit's type scale"],
];

let problems = 0;
let checked = 0;
for (const file of files) {
  const src = readFileSync(file, "utf8");
  if (!/@prismshadow\/penguin-kit/.test(src)) continue;
  checked++;
  const lines = src.split("\n");
  let inBlockComment = false;
  lines.forEach((line, i) => {
    const t = line.trim();
    if (inBlockComment) {
      if (t.includes("*/")) inBlockComment = false;
      return;
    }
    if (t.startsWith("/*") && !t.includes("*/")) {
      inBlockComment = true;
      return;
    }
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
    const prev = (lines[i - 1] ?? "").trim();
    if (/kit-native:/.test(prev) || /kit-native:/.test(line)) return;
    for (const [re, msg] of RULES) {
      const m = line.match(re);
      if (m) {
        problems++;
        const text = msg.replace(/\$(\d)/g, (_, n) => m[Number(n)] ?? "");
        console.log(`${relative(root, file)}:${i + 1}: ${text}\n    ${t.slice(0, 140)}`);
      }
    }
  });
}
console.log(`\ncheck-kit-native: ${checked} kit files checked, ${problems} problem${problems === 1 ? "" : "s"}`);
process.exit(problems ? 1 : 0);
