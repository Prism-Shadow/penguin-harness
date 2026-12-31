// @vitest-environment jsdom
/**
 * ⌘W in the Mac app (lib/dock-tab-in-front.ts) closes the tab in front of the panel that the
 * keyboard is in, a terminal's shell before the terminal, and is the window's anywhere else. The menu
 * bar hears whether there is a tab to close.
 */
import { createElement as h, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Dock,
  DockContent,
  DockHeader,
  DockTab,
  DockTabList,
  Tabs,
} from "@prismshadow/penguin-kit";
import { hasDockTabInFront, subscribeDockTabInFront } from "../src/lib/dock-tab-in-front";
import { setHostForTests, setPlatformForTests } from "../src/lib/shortcuts/platform";
import { mount, run, unmountAll } from "./helpers/dom";

beforeEach(() => {
  setPlatformForTests("mac");
  setHostForTests("desktop");
});
afterEach(async () => {
  await unmountAll();
  document.body.replaceChildren();
  setPlatformForTests(null);
  setHostForTests(null);
});

const closed: string[] = [];
beforeEach(() => void closed.splice(0));

const tab = (id: string) =>
  h(
    DockTab,
    { key: id, value: id, "data-tab-id": id, onClose: () => closed.push(id) } as never,
    id,
  );

/** The page: a composer beside a panel with the given tabs, the first in front. */
function page(tabs: string[], bodies: Record<string, ReactNode> = {}, open = true) {
  return h(
    "main",
    { tabIndex: -1 },
    h("p", { id: "transcript" }),
    h("textarea", { id: "composer" }),
    h(
      Dock,
      { value: tabs[0] ?? null, open } as never,
      h(DockHeader, null, h(DockTabList, null, tabs.map(tab)), h("button", { id: "add" }, "+")),
      tabs.map((id) =>
        h(
          DockContent,
          { key: id, value: id, "data-dock-panel": id } as never,
          bodies[id] ?? h("p", { id: `text-${id}` }, h("input", { id: `field-${id}` })),
        ),
      ),
    ),
  );
}
const shells = (ids: string[]) =>
  h(
    Tabs,
    { value: ids[0] ?? null } as never,
    h(DockTabList, null, ids.map(tab)),
    h("input", { id: "shell" }),
  );

const at = (id: string) => document.getElementById(id)!;
const focus = (id: string) => run(() => at(id).focus());

/** Presses ⌘W; whether the page took the key, so that the menu does not close the window. */
async function closeKey(): Promise<boolean> {
  const event = new KeyboardEvent("keydown", {
    key: "w",
    code: "KeyW",
    metaKey: true,
    bubbles: true,
    cancelable: true,
  });
  await run(() => void (document.activeElement ?? document.body).dispatchEvent(event));
  return event.defaultPrevented;
}

describe("⌘W", () => {
  it("closes the tab in front of the panel the keyboard is in, and else the window", async () => {
    await mount(page(["files", "plan"]));
    await focus("field-files");
    expect(await closeKey()).toBe(true);
    expect(closed).toEqual(["files"]);
    await focus("composer");
    expect(await closeKey()).toBe(false);
    expect(closed).toEqual(["files"]);
  });

  it("closes a shell before the terminal it is in", async () => {
    const { rerender } = await mount(page(["terminal"], { terminal: shells(["sh-1", "sh-2"]) }));
    await focus("shell");
    await closeKey();
    await rerender(page(["terminal"], { terminal: shells([]) }));
    await closeKey();
    expect(closed).toEqual(["sh-1", "terminal"]);
  });

  it("closes the browser's tab from inside a page of it", async () => {
    await mount(page(["browser"], { browser: h("div", { "data-dock-slot": "guests" }) }));
    const layer = document.body.appendChild(document.createElement("div"));
    layer.dataset["dockLayer"] = "guests";
    layer.innerHTML = '<input id="guest" />';
    await focus("guest");
    expect(await closeKey()).toBe(true);
    expect(closed).toEqual(["browser"]);
  });
});

it("tells the menu bar when there is a tab to close, and when there is none", async () => {
  await mount(page(["files"]));
  await focus("composer");
  const told: boolean[] = [];
  const stop = subscribeDockTabInFront(() => told.push(hasDockTabInFront()));
  await focus("field-files");
  await focus("add");
  await focus("composer");
  stop();
  expect(told).toEqual([true, false]);
});
