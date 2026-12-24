/**
 * Given a repository's plugins/ folder, the check answers which plugin an Agent cannot learn to
 * use from its docs.
 *
 * - A plugin with the four sections, its Skills named and its docs packed has no problem.
 * - A plugin with no guide is named.
 * - A section missing, or there with no text, is named.
 * - A Skill the guide does not mention, and a link to a docs page that does not exist, are named.
 * - A guide the package would not deliver (not packed, not contributed) is named; so is one of a
 *   package with only server modules that contributes it to the library no Agent reads it from.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { checkPluginDocs } from "../check-plugin-docs.mjs";

const dirs = [];
after(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const GOOD = [
  "# Demo",
  "## When to use\n\nWhen asked.",
  "## How\n\nRead the `demo-skill` Skill; see [Chat](../../../guides/chat.md).",
  "## Limits\n\nIt cannot fly.",
  "## Extend\n\nAdd a Skill.",
].join("\n\n");

/** A repository with one plugin; `files` replaces or (with null) removes a file of the good one. */
function repositoryWith(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-docs-"));
  dirs.push(root);
  const all = {
    "packages/docs/content/chat.en.md": "# Chat",
    "plugins/demo/package.json": JSON.stringify({ files: ["docs"] }),
    "plugins/demo/src/index.ts": '"PluginLibraryModule.skills": [], "PluginLibraryModule.docs": []',
    "plugins/demo/skills/demo-skill/SKILL.md": "---\nname: demo-skill\n---",
    "plugins/demo/docs/guide.md": GOOD,
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    if (text === null) continue;
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}
const problems = (files) => checkPluginDocs(repositoryWith(files))[0].problems.join("\n");

describe("the plugin docs check", () => {
  it("passes a plugin whose guide is complete and delivered", () => {
    assert.equal(problems(), "");
  });

  it("names a plugin with no guide", () => {
    const [result] = checkPluginDocs(repositoryWith({ "plugins/demo/docs/guide.md": null }));
    assert.equal(result.name, "demo");
    assert.match(result.problems.join("\n"), /guide\.md/);
  });

  it("names a section that is missing or empty", () => {
    assert.match(
      problems({ "plugins/demo/docs/guide.md": GOOD.replace("## Limits", "## Notes") }),
      /Limits/,
    );
    assert.match(
      problems({ "plugins/demo/docs/guide.md": GOOD.replace("It cannot fly.", "") }),
      /Limits/,
    );
  });

  it("names a Skill the guide leaves out", () => {
    assert.match(
      problems({ "plugins/demo/skills/second/SKILL.md": "---\nname: second\n---" }),
      /second/,
    );
  });

  it("names a link to a docs page that does not exist", () => {
    assert.match(
      problems({ "plugins/demo/docs/guide.md": GOOD.replace("guides/chat.md", "guides/chta.md") }),
      /chta/,
    );
  });

  it("names a guide the package would not deliver", () => {
    assert.match(problems({ "plugins/demo/package.json": "{}" }), /package\.json/);
    assert.match(
      problems({ "plugins/demo/src/index.ts": '"PluginLibraryModule.skills": []' }),
      /PluginLibraryModule\.docs/,
    );
  });

  it("asks a package with only server modules for the slot the server reads", () => {
    const only = (slot) => problems({ "plugins/demo/src/index.ts": `"${slot}": []` });
    assert.match(only("PluginLibraryModule.docs"), /DocsModule\.entries/);
    assert.equal(only("DocsModule.entries"), "");
  });
});
