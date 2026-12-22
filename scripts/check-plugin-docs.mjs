#!/usr/bin/env node
/**
 * Every plugin developed here carries a doc for the Agent that uses it, `docs/guide.md`: when to
 * use the plugin, how, its limits and how to extend it. `penguin-kit docs` generates the rest of
 * `docs/` around it, and a running server copies the folder to
 * `$PENGUIN_HOME/docs/reference/plugins/<name>/`. A plugin fails when:
 *
 *   - it has no guide, or the guide lacks one of the four sections or leaves one empty;
 *   - the guide names none of a Skill the plugin ships: it points to the Skills for the how;
 *   - the guide links to a page of the user docs that does not exist;
 *   - the package does not deliver it: `docs` missing from `files`, or no docs contribution in
 *     `src/index.ts`. A package an Agent installs contributes `PluginLibraryModule.docs`; one with
 *     only server modules is in no Agent's library, so it contributes `DocsModule.entries`.
 *
 * Zero install, plain Node builtins, like the check beside it in CI's `plugin-versions` job.
 *
 * Usage: node scripts/check-plugin-docs.mjs [repository root]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SECTIONS = ["When to use", "How", "Limits", "Extend"];

/** Plugins whose guide waits for something, by directory: named in the output, not a failure. */
export const WAITING = new Map([
  [
    "computer-use",
    "it carries its own version, and a new packed file raises it (scripts/lib/own-version-plugins.mjs)",
  ],
]);

const GUIDE = "docs/guide.md";
const contributes = (source, slot) => new RegExp(`["']${slot}["']\\s*:`).test(source);
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

/** The `## ` sections of a Markdown page: heading to body. */
function sectionsOf(markdown) {
  const out = new Map();
  for (const part of markdown.split(/^## /m).slice(1)) {
    const end = part.indexOf("\n");
    out.set(part.slice(0, end).trim(), part.slice(end).trim());
  }
  return out;
}

/** What is wrong with one plugin's guide; empty when nothing is. */
function problemsOf(root, name) {
  const dir = path.join(root, "plugins", name);
  const guide = read(path.join(dir, GUIDE));
  if (guide === null) {
    return [`no ${GUIDE}: write one with the sections ${SECTIONS.join(", ")}`];
  }
  const problems = [];
  const sections = sectionsOf(guide);
  for (const section of SECTIONS) {
    if (!sections.get(section)) problems.push(`${GUIDE} has no text under "## ${section}"`);
  }
  const skillsDir = path.join(dir, "skills");
  for (const skill of fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).sort() : []) {
    if (!fs.existsSync(path.join(skillsDir, skill, "SKILL.md"))) continue;
    if (!guide.includes(`\`${skill}\``)) problems.push(`${GUIDE} does not name the Skill ${skill}`);
  }
  for (const [, page] of guide.matchAll(/\]\((?:\.\.\/)+guides\/([\w-]+)\.md/g)) {
    if (page === "index") continue;
    if (!fs.existsSync(path.join(root, "packages/docs/content", `${page}.en.md`))) {
      problems.push(`${GUIDE} links to the docs page ${page}, which does not exist`);
    }
  }
  if (!JSON.parse(read(path.join(dir, "package.json"))).files?.includes("docs")) {
    problems.push('package.json does not list "docs" in files');
  }
  const source = read(path.join(dir, "src/index.ts")) ?? "";
  const installable = contributes(
    source,
    "PluginLibraryModule\\.(?:skills|hooks|mcpServers|workbenches)",
  );
  const inLibrary = installable && contributes(source, "PluginLibraryModule\\.docs");
  if (!inLibrary && !contributes(source, "DocsModule\\.entries")) {
    const slot = installable ? "PluginLibraryModule.docs" : "DocsModule.entries";
    problems.push(`src/index.ts does not contribute the docs: add ${slot}`);
  }
  return problems;
}

/** Every plugin under `<root>/plugins` with its problems, sorted by name. */
export function checkPluginDocs(root) {
  const pluginsDir = path.join(root, "plugins");
  return fs
    .readdirSync(pluginsDir)
    .filter((name) => fs.existsSync(path.join(pluginsDir, name, "package.json")))
    .sort()
    .map((name) => ({ name, problems: problemsOf(root, name) }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const results = checkPluginDocs(path.resolve(process.argv[2] ?? "."));
  if (results.length === 0) {
    console.error("plugin docs: no plugin found under plugins/, so nothing was checked");
    process.exit(1);
  }
  let failed = 0;
  for (const { name, problems } of results) {
    if (problems.length === 0) continue;
    const waiting = WAITING.get(name);
    if (waiting === undefined) failed += 1;
    for (const problem of problems) {
      console[waiting === undefined ? "error" : "log"](
        `plugin docs: ${name}: ${problem}${waiting === undefined ? "" : ` (waiting: ${waiting})`}`,
      );
    }
  }
  if (failed > 0) process.exit(1);
  const done = results.filter(({ problems }) => problems.length === 0).length;
  console.log(`plugin docs: ${done} of ${results.length} plugins have their agent guide`);
}
