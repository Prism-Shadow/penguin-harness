/** @vitest-environment jsdom */
/**
 * The multi-select pick list says what its search found in the words of the rows it lists:
 *
 * - Given plugin rows (the create dialog's library picker) and a search that matches none, it
 *   says no plugin matches.
 * - Given Skill rows and a search that matches none, it says no Skill matches.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SkillPickList } from "@prismshadow/penguin-ui";
import { en, LocaleProvider, setActiveStrings } from "@prismshadow/penguin-web/internal";
import { field, mount, type, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

beforeEach(() => {
  localStorage.setItem("penguin.lang", "en");
  setActiveStrings(en);
});
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

const row = (name: string) => ({ name, description: `Does ${name}.`, version: "1" });

describe("an empty search in the pick list", () => {
  it("says no plugin matches over plugin rows, and no skill over skill rows", async () => {
    const view = await mount(
      h(
        LocaleProvider,
        null,
        h(SkillPickList, {
          skills: [row("software-development")],
          selected: [],
          onToggle: () => undefined,
          emptyHint: en.agent.createPluginsEmpty,
          searchPlaceholder: en.plugins.searchPlaceholder,
          noMatchHint: en.chat.pluginsNoMatch,
        }),
      ),
    );
    await type(field(en.plugins.searchPlaceholder), "llamafactory");
    expect(view.container.textContent).toContain(en.chat.pluginsNoMatch);
    expect(view.container.textContent).not.toContain(en.chat.skillsNoMatch);
    await view.unmount();

    const skills = await mount(
      h(
        LocaleProvider,
        null,
        h(SkillPickList, {
          skills: [row("penguin-sdk")],
          selected: [],
          onToggle: () => undefined,
          emptyHint: "Nothing to pick.",
          searchPlaceholder: en.chat.skillsSearchPlaceholder,
          noMatchHint: en.chat.skillsNoMatch,
        }),
      ),
    );
    await type(field(en.chat.skillsSearchPlaceholder), "llamafactory");
    expect(skills.container.textContent).toContain(en.chat.skillsNoMatch);
  });
});
