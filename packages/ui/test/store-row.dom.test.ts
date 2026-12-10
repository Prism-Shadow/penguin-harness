// @vitest-environment jsdom
/**
 * The store list's parts on a live page (src/components/showcase/store-row.tsx) and the step
 * trail an install guide heads with (src/components/navigation/step-trail/step-trail.tsx).
 *
 * - A row opens what it names from its words and from a click on its bare surface, and its one
 *   action runs without opening the row.
 * - A row without a meta line shows only its title and description.
 * - The step trail marks the steps behind as done, the one on screen as current, the rest as
 *   ahead; past the last step every step is done.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreList, StoreRow, StoreRowAction } from "../src/components/showcase/store-row";
import { StepTrail } from "../src/components/navigation/step-trail/step-trail";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

async function row(props: { meta?: string; onOpen?: () => void; onAction?: () => void }) {
  const { container } = await mount(
    h(
      StoreList,
      { label: "Plugins" },
      h(StoreRow, {
        icon: h("span", null, "icon"),
        title: "Charts",
        description: "Draw charts",
        ...(props.meta !== undefined ? { meta: props.meta } : {}),
        onOpen: props.onOpen ?? (() => undefined),
        action: h(
          StoreRowAction,
          { "aria-label": "Install Charts", onClick: props.onAction },
          "Install",
        ),
      }),
    ),
  );
  return container.querySelector<HTMLElement>('[role="listitem"]')!;
}

describe("a store row", () => {
  it("opens from its words and its bare surface, and runs its action without opening", async () => {
    const onOpen = vi.fn();
    const onAction = vi.fn();
    const item = await row({ onOpen, onAction, meta: "v1.0.0" });
    item.querySelector<HTMLButtonElement>("[data-store-open]")!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
    item.click();
    expect(onOpen).toHaveBeenCalledTimes(2);
    item.querySelector<HTMLButtonElement>('[aria-label="Install Charts"]')!.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(item.textContent).toContain("v1.0.0");
  });

  it("shows only its title and description without a meta line", async () => {
    const item = await row({});
    const lines = item.querySelectorAll("[data-store-open] .grid > span");
    expect([...lines].map((l) => l.textContent)).toEqual(["Charts", "Draw charts"]);
  });
});

describe("a step trail", () => {
  const states = async (current: number) => {
    const { container } = await mount(
      h(StepTrail, { steps: ["About", "Location", "Install", "Done"], current, label: "Steps" }),
    );
    return [...container.querySelectorAll("li")].map((li) => li.getAttribute("data-step-state"));
  };

  it("marks the steps behind as done, the current one, and the ones ahead", async () => {
    expect(await states(1)).toEqual(["done", "current", "ahead", "ahead"]);
  });

  it("marks every step done past the last", async () => {
    expect(await states(4)).toEqual(["done", "done", "done", "done"]);
  });

  it("names the step on screen as the current step", async () => {
    const { container } = await mount(
      h(StepTrail, { steps: ["About", "Location"], current: 0, label: "Steps" }),
    );
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain("About");
  });
});
