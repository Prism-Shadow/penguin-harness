/**
 * What clicking a draft-screen example puts in the composer (features/chat/example-fill.ts).
 * The click fills the composer and sends nothing, so pressing Send yields exactly the message
 * the card used to submit itself.
 *
 * - The text body becomes the plain prompt, verbatim, replacing whatever was there — never a
 *   `[use_skills]` block, which the send path builds and a user cannot sensibly edit.
 * - Given a prompt with a blank to fill in (a line of its own such as `<Enter your idea>`), the
 *   blank is selected, so what the user types takes its place; given none, the caret is at the top.
 * - Given a selected example, switching to another replaces its skills, including an equally
 *   sized selection; absent skills are filtered and repeated names selected only once.
 * - Given an example with skills, selecting an example with none clears the selection.
 */
import { describe, expect, it } from "vitest";
import { buildExampleFill } from "@prismshadow/penguin-library-session/web/chat/example-fill";
import { buildSkillsMessage } from "@prismshadow/penguin-library-session/web/chat/skill-use";

const PROMPT = "Build a cute penguin sledding game.";

const fill = (over: Partial<Parameters<typeof buildExampleFill>[0]> = {}) =>
  buildExampleFill({
    prompt: PROMPT,
    exampleSkills: [],
    installedSkills: [],
    ...over,
  });

describe("buildExampleFill — what lands in the text body", () => {
  it("is exactly the example's prompt, newlines and all", () => {
    expect(fill().text).toBe(PROMPT);
    const multiline = "Line one.\n\n- a list item\n- another";
    expect(fill({ prompt: multiline }).text).toBe(multiline);
  });

  it("never writes the [use_skills] block into the textarea", () => {
    // The composer wraps the selection at send time; wrapping here would both double it up and
    // leave a marker block in a box the user is meant to edit.
    const f = fill({ exampleSkills: ["web-design"], installedSkills: ["web-design"] });
    expect(f.text).toBe(PROMPT);
    expect(f.text).not.toContain("use_skills");
    expect(f.text).not.toBe(buildSkillsMessage(["web-design"], PROMPT));
  });
});

describe("buildExampleFill — where the user starts typing", () => {
  /** The body after the user types over what the fill selected. */
  const typeInto = (prompt: string, typed: string) => {
    const { text, selection } = fill({ prompt });
    return text.slice(0, selection.start) + typed + text.slice(selection.end);
  };

  it("typing replaces the prompt's blank, in either language", () => {
    expect(typeInto("Build an app:\n<Enter your idea>\n\nExample: a list.", "An expense log")).toBe(
      "Build an app:\nAn expense log\n\nExample: a list.",
    );
    expect(typeInto("构建一个应用：\n<输入你的想法>", "记账本")).toBe("构建一个应用：\n记账本");
  });

  it("without a blank, typing goes in at the top and replaces nothing", () => {
    for (const prompt of [PROMPT, "Keep this markup:\n<div>\n<br />\n<a href=x y>", "If a <b c> d"])
      expect(typeInto(prompt, "Now: ")).toBe("Now: " + prompt);
  });
});

describe("buildExampleFill — what lands in the skills dropdown", () => {
  it("preselects the example's skills", () => {
    expect(fill({ exampleSkills: ["web-design"], installedSkills: ["web-design"] }).skills).toEqual(
      ["web-design"],
    );
  });

  it("drops skills the selected Agent has not installed", () => {
    // Pinning a Skill that isn't there is what the old auto-submit filtered out too.
    const f = fill({
      exampleSkills: ["penguin-sdk", "web-design"],
      installedSkills: ["web-design"],
    });
    expect(f.skills).toEqual(["web-design"]);
  });

  it("switching examples replaces equally sized selections without duplicates", () => {
    const installedSkills = ["penguin-plugin", "web-design", "memory"];
    const first = fill({ exampleSkills: ["memory"], installedSkills });
    const next = fill({ exampleSkills: ["penguin-plugin", "penguin-plugin"], installedSkills });
    expect(first.skills).toEqual(["memory"]);
    expect(next.skills).toEqual(["penguin-plugin"]);
    expect(buildSkillsMessage(next.skills, next.text)).not.toContain("memory");
  });

  it("selecting an example that pins nothing clears the skills", () => {
    fill({ exampleSkills: ["web-design"], installedSkills: ["web-design"] });
    expect(fill({ installedSkills: ["web-design"] }).skills).toEqual([]);
  });
});
