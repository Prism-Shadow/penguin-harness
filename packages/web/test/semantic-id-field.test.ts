/**
 * The shared semantic id field (features/semantic-id/semantic-id-field.tsx): the one piece of its
 * logic that is not the notice — what goes in a box that draws part of the id in front of itself.
 *
 * - Given the server's proposal and no drawn prefix, the box holds the proposal whole.
 * - Given a prefix the box draws (a non-admin's Project id), the box holds the rest.
 * - Given a proposal that does not start with that prefix, the box holds it whole, for
 *   validation to name.
 * - An id is made here from the name's letters and digits, Chinese by its pinyin initials; a name
 *   with none gets a neutral one, a taken one a number behind it. It always keeps the rule.
 */
import { describe, expect, it } from "vitest";
import { proposalValue } from "../src/features/semantic-id/id-suggest-notice";
import { idFromName } from "../src/features/semantic-id/id-from-name";
import { SEMANTIC_ID_PATTERN } from "../src/lib/semantic-id";

describe("proposalValue", () => {
  it("fills the box with the proposal as the server answered it", () => {
    expect(proposalValue("report_writer", undefined)).toBe("report_writer");
  });

  it("leaves out the part a non-admin's Project id box draws in front of itself", () => {
    expect(proposalValue("alice-research_lab", "alice-")).toBe("research_lab");
  });

  it("keeps an id that does not start with that part whole, for validation to name", () => {
    expect(proposalValue("research_lab", "alice-")).toBe("research_lab");
  });
});

describe("idFromName", () => {
  it.each([
    ["Docs Site", "project", "docs_site"],
    ["Café 24/7!", "project", "cafe_24_7"],
    ["2026 plan", "project", "project_2026_plan"],
    ["科研论文", "project", "kylw"],
    ["科研 Papers", "agent", "ky_papers"],
    ["公司", "org", "co_gs"],
    ["Night shift", "channel", "ch_night_shift"],
    ["x", "project", "project_x"],
    ["科研网关", "provider", "kywg"],
    ["！", "provider", "provider_3f2a"],
    ["🐧🐧", "agent", "agent_3f2a"],
    ["！", "channel", "ch_3f2a"],
    ["A name that goes on and on for far too long", "project", "a_name_that_goes_on_and_on_f"],
  ] as const)("makes an id of %j for a new %s", (name, kind, id) => {
    expect(idFromName(name, kind, "3f2a", [])).toBe(id);
    expect(id).toMatch(SEMANTIC_ID_PATTERN);
  });

  it("puts a number behind an id that is taken", () => {
    expect(idFromName("Docs", "agent", "3f2a", ["docs"])).toBe("docs_2");
    expect(idFromName("Docs", "agent", "3f2a", ["docs", "docs_2"])).toBe("docs_3");
  });
});
