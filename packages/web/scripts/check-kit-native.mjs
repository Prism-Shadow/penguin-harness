#!/usr/bin/env node
/**
 * Whether a screen is written in the kit's own components: the part of the UI rules
 * (library/ui-rules) that asks for them, over the files being worked on. The rules, their fixes
 * and the exceptions (`// ui-allow <rule>: <reason>`) live there; `node scripts/check-ui-rules.mjs`
 * runs all of them over the whole repository.
 *
 * Usage: node packages/web/scripts/check-kit-native.mjs [files…] [--all]
 *   With no files, checks the files changed against ui-rewrite's P4 base.
 *   --all checks every .tsx under packages/web/src, library/*\/src/web and plugins/*\/src/web.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { tsImport } from "tsx/esm/api";

const RULES = ["raw-control", "kit-class", "raw-z-index", "fixed-color", "px-text", "small-text"];
const root = resolve(import.meta.dirname, "../../..");
const { scan } = await tsImport(resolve(root, "library/ui-rules/src/index.ts"), import.meta.url);

const args = process.argv.slice(2);
let files = args.filter((a) => !a.startsWith("--")).map((f) => relative(root, resolve(f)));
if (files.length === 0) {
  const list = args.includes("--all") ? ["ls-files"] : ["diff", "--name-only", "b4fde291a"];
  files = execFileSync("git", [...list, "--", "packages/web/src", "library", "plugins"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .filter((f) => /^(packages\/web\/src|(library|plugins)\/[^/]+\/src\/web)\/.*\.tsx$/.test(f))
    .filter((f) => !/\/test\/|\.test\.tsx$/.test(f) && existsSync(resolve(root, f)));
}

const { findings } = scan(
  files.map((path) => ({ path, text: readFileSync(resolve(root, path), "utf8") })),
  { surface: "product", rules: RULES },
);
for (const f of findings)
  console.log(`${f.path}:${f.line}: ${f.found} [${f.rule}]${f.write ? `; write ${f.write}` : ""}`);
console.log(
  `check-kit-native: ${files.length} files checked, ${findings.length} problem${findings.length === 1 ? "" : "s"}`,
);
process.exitCode = findings.length > 0 ? 1 : 0;
