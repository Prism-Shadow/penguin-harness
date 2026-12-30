// @vitest-environment jsdom
/**
 * A composer toolbar's toggles and the room they have (components/chat/composer/toolbar-labels.ts),
 * on a real page. The page has no layout here, so a stand-in gives each control its width.
 *
 * - Given room for a toggle's name beside the other controls at their full widths, the card says
 *   the names are shown.
 * - Given a longer model name that would have to be cut for it, the card says they are hidden, so
 *   its caller can name what is on elsewhere; with a short one again they are back.
 * - Given a dictation's strip in place of the tools, the answer stays as it was.
 */
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComposerCard } from "../src/components/chat/composer/composer";
import { ToolbarToggle } from "../src/components/chat/composer/toolbar-toggle";
import { mount, unmountAll } from "./helpers/dom";

const ROOM = 300;
const TOGGLE = { mark: 36, named: 136 };

let resized: Array<() => void> = [];
/** The model's name, whose length is its width; the tools have what it leaves of the row. */
let model = "";
const row = () => document.querySelector<HTMLElement>("[data-labels]");
const resize = () => act(() => resized.forEach((run) => run()));

beforeEach(() => {
  resized = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly run: () => void) {
        resized.push(run);
      }
      observe() {}
      disconnect() {
        resized = resized.filter((run) => run !== this.run);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => ROOM - model.length * 10,
  );
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(() =>
    row()?.dataset["labels"] === "shown" ? TOGGLE.named : TOGGLE.mark,
  );
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the names of a composer toolbar's toggles", () => {
  it("show while nothing beside them has to be cut, and the caller hears it", async () => {
    let shown: boolean | undefined;
    const card = (strip?: string) =>
      createElement(ComposerCard, {
        textarea: { defaultValue: "" },
        tools: createElement(ToolbarToggle, {
          glyph: "*",
          label: "Double check",
          tooltip: "Checks the answer first",
          on: true,
          onToggle: () => {},
        }),
        ...(strip !== undefined ? { strip } : {}),
        actions: createElement("span", null, model),
        onToolbarLabels: (now: boolean) => (shown = now),
      });
    model = "short";
    const ui = await mount(card());
    expect(shown).toBe(true);

    model = "a-very-long-model-name";
    await ui.rerender(card());
    resize();
    expect(shown).toBe(false);

    model = "short";
    await ui.rerender(card("Listening"));
    resize();
    expect(shown).toBe(false);
    await ui.rerender(card());
    expect(shown).toBe(true);
  });
});
