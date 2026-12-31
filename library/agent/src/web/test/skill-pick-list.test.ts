/** @vitest-environment jsdom */
/**
 * The pick list goes by keyboard: Down and Up between the search box and the rows, Enter flips the row it is on, and in the search box the one match that is left.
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
