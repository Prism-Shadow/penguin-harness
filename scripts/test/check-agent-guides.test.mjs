import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkGuides, checkPage, headings, repository } from "../check-agent-guides.mjs";

/** A made-up repository: its files and what they say. */
const texts = {
  "AGENTS.md": "",
  "package.json": "{}",
  "scripts/look.mjs": 'if (argv.includes("--fix")) fix();',
  "packages/kit/DESIGN.md": "# Design\n\n## Colour, and kinds\n",
  "packages/web/src/lib/strings.ts": "",
  "packages/web/scripts/gen.mjs": "",
  "library/terminal/src/web/strings.ts": "",
  ".agents/skills/looks/SKILL.md": "",
  ".agents/skills/looks/reference/forms.md": "",
};
const repo = {
  files: Object.keys(texts),
  packages: new Map([
    ["", { dir: "", scripts: ["lint"] }],
    ["@prismshadow/penguin-web", { dir: "packages/web", scripts: ["typecheck"] }],
  ]),
  read: (path) => texts[path],
};
const problems = (markdown, page = "AGENTS.md") => checkPage(page, markdown, repo).problems;

test("what exists passes, however it is named", () => {
  for (const markdown of [
    "`packages/web/src/lib/strings.ts`, `packages/web/src/`, `src/web/strings.ts`, `DESIGN.md`",
    "`library/*/src/web`, `library/<name>/src/web/strings.ts`, `packages/**/*.mjs`",
    "`packages/web/src/lib/strings.ts:12`",
    "`node scripts/look.mjs --fix`, `pnpm lint`, `pnpm install`",
    "`pnpm --filter @prismshadow/penguin-web exec node scripts/gen.mjs`",
    "```sh\npnpm --filter @prismshadow/penguin-web typecheck   # a word on it\n```",
    "the `looks` skill, [forms](.agents/skills/looks/reference/forms.md)",
    "[kinds](packages/kit/DESIGN.md#colour-and-kinds)",
  ]) {
    const { checked, problems } = checkPage("AGENTS.md", markdown, repo);
    assert.deepEqual(problems, [], markdown);
    assert.ok(checked > 0, `nothing was looked up in: ${markdown}`);
  }
});

test("what doesn't exist is named, with its line", () => {
  for (const [markdown, problem] of [
    ["one\n\n`packages/web/src/lib/gone.ts`", "3: packages/web/src/lib/gone.ts doesn't exist"],
    ["`packages/gone`", "1: packages/gone doesn't exist"],
    ["`src/web/gone.ts`", "1: src/web/gone.ts doesn't exist"],
    ["`ings.ts`", "1: ings.ts doesn't exist"],
    ["`library/*/src/gone`", "1: library/*/src/gone doesn't exist"],
    ["`node scripts/gone.mjs`", "1: scripts/gone.mjs doesn't exist"],
    ["`node scripts/look.mjs --all`", "1: scripts/look.mjs has no --all"],
    ["`pnpm gone`", '1: the root has no script "gone"'],
    ["`pnpm --filter @prismshadow/penguin-web gone`", '1: packages/web has no script "gone"'],
    ["`@prismshadow/penguin-gone`", "1: no package is called @prismshadow/penguin-gone"],
    ["text\n\n```sh\npnpm lint\npnpm gone\n```", '5: the root has no script "gone"'],
    ["the `gone` skill", "1: no skill is called gone"],
    ["@gone.md", "1: gone.md doesn't exist"],
    ["[a](gone.md)", "1: the link to gone.md leads nowhere"],
    ["[a](packages/kit/DESIGN.md#gone)", "1: packages/kit/DESIGN.md has no heading #gone"],
  ])
    assert.ok(problems(markdown).includes(`AGENTS.md:${problem}`), markdown);
});

test("a link is read from its page's folder", () => {
  const page = ".agents/skills/looks/SKILL.md";
  assert.deepEqual(problems("[forms](reference/forms.md)", page), []);
  assert.equal(problems("[forms](forms.md)", page).length, 1);
});

test("a person's own files, example code and names in it are left alone", () => {
  for (const markdown of [
    '`~/.penguin/data`, `/settings/general`, `useInstantSetting`, `variant="raised"`, `z-menu`',
    '```tsx\nimport { Mine } from "./mine.ts";\n```',
  ])
    assert.deepEqual(problems(markdown), [], markdown);
});

test("a guide that is gone, or a page with nothing to look up, is a problem", () => {
  assert.equal(checkGuides(repo, ["AGENTS.md"]).problems.length, 1);
  assert.equal(checkGuides(repo, ["gone/"]).problems.length, 1);
  // One full page of a guide doesn't stand in for an empty one beside it.
  const read = (path) => (path.endsWith("reference/forms.md") ? "`DESIGN.md`" : texts[path]);
  assert.deepEqual(checkGuides({ ...repo, read }, [".agents/skills/looks/"]).problems, [
    ".agents/skills/looks/SKILL.md: nothing to look up was found, so nothing was checked",
  ]);
});

test("heading ids are GitHub's", () => {
  assert.deepEqual(
    [...headings('# The "?" or the fold\n## A `Fold`\n## A `Fold`\n```sh\n# no heading\n```\n')],
    ["the--or-the-fold", "a-fold", "a-fold-1"],
  );
});

test("this repository's guides name only what is there", () => {
  const repo = repository(fileURLToPath(new URL("../..", import.meta.url)));
  // Found where agents look for skills, and one source.
  assert.ok(repo.files.includes(".agents/skills/penguin-kit/SKILL.md"));
  assert.match(repo.read("CLAUDE.md"), /^@AGENTS\.md$/m);
  assert.deepEqual(checkGuides(repo).problems, []);
});
