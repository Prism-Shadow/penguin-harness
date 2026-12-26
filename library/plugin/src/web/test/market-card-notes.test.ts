// @vitest-environment jsdom
/**
 * What a market row says about a plugin that cannot run here. The row's title stretches over the
 * whole row, so a word with a note on hover has to stand with the actions, which lie over it:
 * under it the pointer never reaches the word and its note never shows.
 */
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MarketPluginCard } from "../plugin-market-card";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

const shown = (over: Partial<Parameters<typeof MarketPluginCard>[0]> = {}) => ({
  layout: "row" as const,
  title: "Step Notes",
  description: "Keeps notes of a run's steps.",
  icon: null,
  onOpen: vi.fn(),
  action: { mark: "Installed" },
  ...over,
});

it("keeps a word with a hover note beside the actions, over the title's area", async () => {
  const props = shown({
    meta: "[SSH: gpu]",
    state: { label: "Incompatible", tone: "warning", hint: "Needs a newer version" },
  });
  await mount(createElement(MarketPluginCard, props));
  const badge = document.querySelector('[data-testid="plugin-state"]')!;
  expect(badge.textContent).toBe("Incompatible");
  expect(badge.closest('[data-slot="item-actions"]')).not.toBeNull();
  // The line under the description has no note: a press there is the title's.
  expect(document.querySelector("[data-store-meta]")!.textContent).toBe("[SSH: gpu]");
  await click(document.querySelector<HTMLElement>("[data-store-open]")!);
  expect(props.onOpen).toHaveBeenCalledTimes(1);
});

it("offers nothing where nothing can be done, and still opens the details", async () => {
  const props = shown({ description: "Runs only on Windows", action: null });
  await mount(createElement(MarketPluginCard, props));
  expect(document.querySelector("[data-market-action]")).toBeNull();
  expect(document.body.textContent).toContain("Runs only on Windows");
  await click(document.querySelector<HTMLElement>("[data-store-open]")!);
  expect(props.onOpen).toHaveBeenCalledTimes(1);
});

it("a choice for a batch is a toggle: one name in both states, and its state told", async () => {
  const onClick = vi.fn();
  const action = (label: string, pressed: boolean) => ({
    kind: "batch",
    label,
    ariaLabel: "Select Step Notes",
    disabled: false,
    pressed,
    onClick,
  });
  const page = await mount(
    createElement(MarketPluginCard, shown({ action: action("Select", false) })),
  );
  const choice = () => document.querySelector<HTMLElement>('[data-market-action="batch"]')!;
  expect(choice().getAttribute("aria-pressed")).toBe("false");
  await click(choice());
  expect(onClick).toHaveBeenCalledTimes(1);
  await page.rerender(createElement(MarketPluginCard, shown({ action: action("Selected", true) })));
  expect(choice().getAttribute("aria-pressed")).toBe("true");
  expect(choice().getAttribute("aria-label")).toBe("Select Step Notes");
  expect(choice().textContent).toBe("Selected");
});
