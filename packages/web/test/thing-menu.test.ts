// @vitest-environment jsdom
/**
 * The "…" of a thing (components/ui/thing-menu.tsx), under the app's TooltipProvider: its menu
 * opens at the button, so the button has to stay the same element while the menu opens and closes.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { Item, TooltipProvider } from "@prismshadow/penguin-kit";
import { ThingMenu, ThingMenuButton } from "../src/components/ui/thing-menu";
import { click, mount, pressEscape, unmountAll, waitFor } from "./helpers/dom";

afterEach(unmountAll);

describe("ThingMenuButton", () => {
  it("stays the same button while its menu opens and closes", async () => {
    const getItems = () => [
      { id: "edit", label: "Edit", icon: null, group: "change" as const, onSelect: () => {} },
    ];
    const { container } = await mount(
      h(
        TooltipProvider,
        null,
        h(ThingMenu, {
          getItems,
          render: h(Item),
          children: h(ThingMenuButton, { label: "Actions for Deploy key" }),
        }),
      ),
    );
    const find = () => container.querySelector('[aria-label="Actions for Deploy key"]')!;
    const before = find();
    await click(before);
    await waitFor(() => document.querySelector("[role=menuitem]") !== null);
    expect(find()).toBe(before);
    await pressEscape();
    await waitFor(() => document.querySelector("[role=menuitem]") === null);
    expect(find()).toBe(before);
  });
});
