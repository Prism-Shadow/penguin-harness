#!/usr/bin/env node
/**
 * What is written down by hand about the built-in plugins says what the repository holds:
 *
 *   - the "Built-in library" table of packages/docs/content/skills.{en,zh}.md has a row for every
 *     plugin the server, the CLI or the desktop app ships (their `@penguinharness/*` packages), and
 *     both languages have the same rows. The table may name more: plugins the market downloads;
 *   - no `plugins/*` package is behind the repository's version. Release prep raises each one with
 *     the rest, by hand; a plugin added under another number is easy to miss, and the desktop app
 *     then shows a version npm never had. BEHIND names the ones that are behind on purpose. The
 *     plugins of scripts/lib/own-version-plugins.mjs carry their own version and are not compared.
 *
 * Usage: node scripts/check-plugin-lists.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OWN_VERSION } from "./lib/own-version-plugins.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCOPE = "@penguinharness/";
const HOSTS = ["packages/server", "packages/cli", "packages/desktop"];
/** The page of each language, and the heading its table stands under. */
const TABLES = [
  ["packages/docs/content/skills.en.md", "## Built-in library"],
  ["packages/docs/content/skills.zh.md", "## 内置插件库"],
];

const SANDBOX = "the sandbox backends keep their own line; the release stamps its version on npm's";
const ENGINE = "released by its own tag (.github/workflows/agent-state-gix.yml)";
/** Plugins whose package.json stays behind the repository's version, each with the reason. */
export const BEHIND = new Map([
  ["sandbox-bwrap", SANDBOX],
  ["sandbox-dsh", SANDBOX],
  ["sandbox-seatbelt", SANDBOX],
  ["sandbox-wsl", SANDBOX],
  ["agent-state-gix", ENGINE],
  ["agent-state-gitcl", ENGINE],
]);

/** The plugins the table under `heading` names: the code names in the second column of its rows. */
export function tableRows(markdown, heading) {
  const names = [];
  const lines = markdown.split("\n");
  const start = lines.indexOf(heading);
  if (start === -1) return names;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("## ")) break;
    const cell = /^\|[^|]*\| ((?:`[a-z0-9-]+`(?:, |、)?)+) \|/.exec(line)?.[1];
    if (cell !== undefined) names.push(...[...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  }
  return names;
}

const behind = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split("-")[0].split(".").map(Number));
  const i = x.findIndex((n, at) => n !== y[at]);
  return i !== -1 && x[i] < y[i];
};

/** Every problem under `root`, one line each. */
export function pluginListProblems(root = REPO) {
  const text = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const json = (file) => JSON.parse(text(file));
  const problems = [];

  const shipped = new Set();
  for (const host of HOSTS) {
    const { dependencies, devDependencies } = json(`${host}/package.json`);
    for (const name of Object.keys({ ...dependencies, ...devDependencies }))
      if (name.startsWith(SCOPE)) shipped.add(name.slice(SCOPE.length));
  }
  const tables = TABLES.map(([file, heading]) => ({
    file,
    rows: new Set(tableRows(text(file), heading)),
  }));
  const named = new Set(tables.flatMap(({ rows }) => [...rows]));
  for (const { file, rows } of tables) {
    for (const name of [...new Set([...shipped, ...named])].sort())
      if (!rows.has(name))
        problems.push(`${file}: the built-in library table has no row for ${name}`);
  }

  const { version } = json("package.json");
  const dirs = fs
    .readdirSync(path.join(root, "plugins"))
    .filter((dir) => fs.existsSync(path.join(root, "plugins", dir, "package.json")));
  for (const dir of dirs) {
    const plugin = json(`plugins/${dir}/package.json`);
    if (OWN_VERSION.has(plugin.name) || BEHIND.has(dir)) continue;
    if (behind(plugin.version, version))
      problems.push(
        `plugins/${dir}/package.json: version ${plugin.version} is behind the repository's ${version}; ` +
          "raise it, or name the plugin in BEHIND (scripts/check-plugin-lists.mjs) with the reason",
      );
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = pluginListProblems();
  if (problems.length > 0) {
    console.error(`plugin lists:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log("plugin lists: the docs table and the versions match the plugins");
}
