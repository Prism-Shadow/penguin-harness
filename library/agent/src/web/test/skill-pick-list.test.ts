/** @vitest-environment jsdom */
/**
 * The multi-select pick list says what its search found in the words of the rows it lists:
 *
 * - Given plugin rows (the create dialog's library picker) and a search that matches none, it
 *   says no plugin matches.
 * - Given Skill rows and a search that matches none, it says no Skill matches.
 *
 * And it goes by keyboard: Down and Up between the search box and the rows, Enter flips the row it
 * is on, and in the search box the one match that is left.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkillPickList } from "@prismshadow/penguin-library-agent/web/skills";
import { en, LocaleProvider, setActiveStrings } from "@prismshadow/penguin-web/internal";
import { field, mount, run, type, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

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
        }),
      ),
    );
    await type(field(en.chat.skillsSearchPlaceholder), "llamafactory");
    expect(skills.container.textContent).toContain(en.chat.skillsNoMatch);
  });
});

describe("the pick list by keyboard", () => {
  const press = (key: string) =>
    run(() =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      ),
    );

  it("walks from the search box through the rows and flips the one it is on", async () => {
    const onToggle = vi.fn();
    await mount(
      h(
        LocaleProvider,
        null,
        h(SkillPickList, {
          skills: [row("alpha"), row("beta"), row("gamma")],
          selected: [],
          onToggle,
          emptyHint: "Nothing to pick.",
        }),
      ),
    );
    const search = field(en.chat.skillsSearchPlaceholder);
    search.focus();
    await press("Enter");
    expect(onToggle).not.toHaveBeenCalled();
    await press("ArrowDown");
    await press("ArrowDown");
    await press("Enter");
    expect(onToggle).toHaveBeenLastCalledWith("beta");
    await press("ArrowUp");
    await press("ArrowUp");
    expect(document.activeElement).toBe(search);

    await type(search, "gam");
    await press("Enter");
    expect(onToggle).toHaveBeenLastCalledWith("gamma");
    expect(onToggle).toHaveBeenCalledTimes(2);
  });
});
