import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { pluginListProblems, tableRows } from "../check-plugin-lists.mjs";

const page = (heading, names) =>
  [
    heading,
    "",
    "| Category | Plugin | Purpose |",
    "| --- | --- | --- |",
    ...names.map((name) => `| | \`${name}\` | What it does |`),
    "",
    "## How it works",
    "",
    "| Field | Meaning | Default |",
    "| x | `later` | A table of another section |",
  ].join("\n");

/** A made-up repository at 0.3.0 that ships `alpha` and `beta`. */
function repository(t, { en = ["alpha", "beta"], zh = en, versions = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-lists-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    const text = typeof value === "string" ? value : JSON.stringify(value);
    fs.writeFileSync(path.join(root, file), text);
  };
  write("package.json", { version: "0.3.0" });
  write("packages/server/package.json", { dependencies: { "@penguinharness/alpha": "1" } });
  write("packages/cli/package.json", {});
  write("packages/desktop/package.json", { devDependencies: { "@penguinharness/beta": "1" } });
  write("packages/docs/content/skills.en.md", page("## Built-in library", en));
  write("packages/docs/content/skills.zh.md", page("## 内置插件库", zh));
  for (const [dir, version] of Object.entries({ alpha: "0.3.0", ...versions }))
    write(`plugins/${dir}/package.json`, { name: `@penguinharness/${dir}`, version });
  return root;
}

test("a repository in step has no problem, and plugins from the market may have rows", (t) => {
  assert.deepEqual(pluginListProblems(repository(t, { en: ["alpha", "beta", "market"] })), []);
});

test("a shipped plugin without a row is named, whichever app ships it", (t) => {
  assert.deepEqual(pluginListProblems(repository(t, { en: ["alpha"] })), [
    "packages/docs/content/skills.en.md: the built-in library table has no row for beta",
    "packages/docs/content/skills.zh.md: the built-in library table has no row for beta",
  ]);
});

test("a row in one language only is named", (t) => {
  const root = repository(t, { en: ["alpha", "beta", "market"], zh: ["alpha", "beta"] });
  assert.deepEqual(pluginListProblems(root), [
    "packages/docs/content/skills.zh.md: the built-in library table has no row for market",
  ]);
});

test("a plugin behind the repository is named, unless it is behind on purpose or ahead", (t) => {
  const versions = {
    gamma: "0.2.9",
    delta: "0.3.1",
    "sandbox-bwrap": "0.2.3",
    "computer-use": "0.1.8",
  };
  const problems = pluginListProblems(repository(t, { versions }));
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /^plugins\/gamma\/package\.json: version 0\.2\.9 is behind .* 0\.3\.0;/,
  );
});

test("several names in one cell count, in both languages' commas", () => {
  assert.deepEqual(tableRows("## L\n| S | `a`, `b` | x |\n| S | `c`、`d` | x |", "## L"), [
    ..."abcd",
  ]);
});
