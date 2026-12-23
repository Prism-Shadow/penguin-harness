// @vitest-environment jsdom
/**
 * ⌘W in the Mac app (lib/dock-tab-in-front.ts): what it closes follows the keyboard.
 *
 * - Given the keyboard in a panel, ⌘W closes the tab in front there, the way the tab closes itself
 *   (its owner may ask first), and the window is left alone.
 * - Given a panel whose front tab has tabs of its own (a terminal's shells), ⌘W closes the one in
 *   front of those, and the panel's own tab once there is none.
 * - Given a press on something in the panel that takes no focus, or a tab just closed with the
 *   focus in it, the keyboard is still in that panel.
 * - Given the keyboard anywhere else, or a panel with no tab or put away, the key is left to the
 *   window. A menu or a dialog in between changes nothing.
 * - Given a browser page, which is drawn over its panel from outside it, ⌘W is that panel's.
 * - Given a page of any kind that can lie over a panel from outside it (App Center, an app, a page
 *   of ours, the Agents' apps), ⌘W is that panel's, from its fields, its text and an app's frame.
 *   The same page on its own leaves the key to the window, and so does another conversation.
 * - Given each change, the menu bar hears whether there is a tab to close.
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
import { emptyLayout, type OpenPage } from "../src/lib/page-layout";
import { sessionAppPair, slotDomId } from "../src/lib/session-app-dock";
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

/** Every kind of page there is, and whether one can lie over a conversation's panel. */
const PAGES: Record<OpenPage["kind"], { id: string; over: boolean }> = {
  session: { id: "chat:there", over: false },
  catalog: { id: "catalog", over: true },
  window: { id: "app:default_agent/board", over: true },
  system: { id: "system:models", over: true },
  workbenches: { id: "workbenches", over: true },
};

const at = (id: string) => document.getElementById(id)!;
/** A press, which moves the focus to the nearest thing around that takes it: the page, at last. */
const press = (id: string) =>
  run(() => {
    at(id).dispatchEvent(new Event("pointerdown", { bubbles: true }));
    at(id).closest<HTMLElement>("input, textarea, button, [tabindex]")?.focus();
  });
const focus = (id: string) => run(() => at(id).focus());
/** A press inside a frame: the page hears only that its window lost the focus, to the frame. */
const enterFrame = (id: string) =>
  run(async () => {
    at(id).focus();
    window.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve));
  });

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

  it("stays with the panel after a press on its text, and after its focused tab went", async () => {
    const { rerender } = await mount(page(["files", "plan"]));
    await press("text-files");
    await closeKey();
    await focus("field-files");
    await rerender(page(["plan"]));
    expect(document.activeElement).toBe(document.body);
    expect(await closeKey()).toBe(true);
    expect(closed).toEqual(["files", "plan"]);
    await press("transcript");
    expect(await closeKey()).toBe(false);
    expect(closed).toEqual(["files", "plan"]);
  });

  it("is the window's when the panel has no tab, or is put away", async () => {
    const { rerender } = await mount(page(["files"]));
    await focus("add");
    await rerender(page([]));
    expect(await closeKey()).toBe(false);
    await rerender(page(["files"]));
    await focus("add");
    await rerender(page(["files"], {}, false));
    expect(await closeKey()).toBe(false);
    expect(closed).toEqual([]);
  });

  it("is not moved by a menu or a dialog opened over the panel", async () => {
    await mount(page(["files"]));
    await focus("field-files");
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "alertdialog");
    dialog.innerHTML = '<button id="cancel">Cancel</button>';
    await press("cancel");
    await focus("cancel");
    dialog.remove();
    expect(await closeKey()).toBe(true);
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

  it.each(Object.entries(PAGES))("in a page over the panel (%s)", async (kind, { id, over }) => {
    const host = { id: "chat:here", kind: "session", title: "Here", path: "/chat/here" } as const;
    const docked = { id, kind: kind as OpenPage["kind"], title: id, path: "/", catalogDock: true };
    const layout = { ...emptyLayout, pages: [host, docked], visible: [host.id, id] };
    expect(sessionAppPair(layout) !== null).toBe(over);

    const anchor = h("div", { "aria-owns": over ? slotDomId(id) : undefined });
    const { rerender } = await mount(page([id, "files"], { [id]: anchor }));
    const slot = document.querySelector("main")!.appendChild(document.createElement("div"));
    slot.id = slotDomId(id);
    slot.dataset["workspacePage"] = id;
    slot.innerHTML = '<input id="field" /><p id="text">Text</p><iframe id="frame"></iframe>';
    for (const reach of [() => focus("field"), () => press("text"), () => enterFrame("frame")]) {
      await focus("composer");
      expect(await closeKey()).toBe(false);
      await reach();
      expect(await closeKey()).toBe(over);
    }
    expect(closed).toEqual(over ? [id, id, id] : []);

    // Its tab is gone from the panel: the page stands alone, and the key is the window's.
    await rerender(page(["files"]));
    await focus("composer");
    await focus("field");
    expect(await closeKey()).toBe(false);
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
