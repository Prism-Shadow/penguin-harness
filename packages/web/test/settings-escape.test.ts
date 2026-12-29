// @vitest-environment jsdom
/**
 * Escape in Settings (lib/escape-leaves.ts), with the sidebar beside the page as the app draws them.
 *
 * - Text in a field keeps the key once: the search field clears first; a setting's field stays as
 *   it is and gives up the focus. The next press leaves for the page Settings was opened from.
 * - An open list takes the key and closes; the next press leaves.
 * - A key press an input method is composing with, and one something on the page answered, stay.
 */
import { act, createElement as h } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit";
import { SettingsSidebarColumn } from "@prismshadow/penguin-library-setting/web/settings-sidebar";
import { kitLayerOpen } from "../src/lib/kit-layers";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { adminSettingsServer } from "./helpers/admin-settings";
import { field, mount, run, settle, type, unmountAll, waitFor } from "./helpers/dom";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

let router: DataRouter;

/** Beside Settings' own controls: a list, and something that answers keys itself. */
function Extras() {
  return h(
    "div",
    { id: "extras" },
    h(
      Select,
      { defaultValue: "a", items: [{ value: "a", label: "First" }] },
      h(SelectTrigger, { "aria-label": "List" }, h(SelectValue)),
      h(SelectContent, null, h(SelectItem, { value: "a" }, "First")),
    ),
    h("div", {
      "aria-label": "Answers",
      tabIndex: 0,
      onKeyDown: (event: React.KeyboardEvent) => event.preventDefault(),
    }),
  );
}

async function open(path: string) {
  adminSettingsServer();
  const page = settingsTree(h(SettingsSidebarColumn, {}), h(Extras));
  router = createMemoryRouter([{ path: "*", element: page }], { initialEntries: ["/chat/abc"] });
  await mount(h(RouterProvider, { router }));
  await settle();
  await run(() => void router.navigate(path));
  await settle();
}

const here = () => router.state.location.pathname;
const named = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
const focus = (el: HTMLElement) => act(async () => el.focus());

/** Escape as a browser sends it: from the focused element, and cancelable. */
async function escape(init: KeyboardEventInit = {}): Promise<void> {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init }),
    );
  });
  await settle();
}

describe("Escape in Settings", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(stubMatchMedia);
  afterEach(async () => {
    await unmountAll();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("clears the filled search field first, and leaves on the next press", async () => {
    await open("/settings/account");
    const search = field(en.settingsPage.searchLabel);
    await focus(search);
    await type(search, "proxy");
    await escape();
    expect(here()).toBe("/settings/account");
    expect(search.value).toBe("");
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves a setting's filled field first, its text kept, and Settings on the next press", async () => {
    await open("/settings/server");
    await waitFor(() => document.querySelector("input:enabled") !== null);
    const proxy = () => field(en.settings.proxyAddress);
    await waitFor(() => proxy().value !== "");
    const text = proxy().value;
    await focus(proxy());
    await escape();
    expect(here()).toBe("/settings/server");
    expect(proxy().value).toBe(text);
    expect(document.activeElement).toBe(document.body);
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("closes an open list first, and leaves on the next press", async () => {
    await open("/settings/account");
    const trigger = named("List");
    await focus(trigger);
    await act(async () => {
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
      );
    });
    await waitFor(() => trigger.getAttribute("aria-expanded") === "true");
    // What the app's own shortcuts ask too: none runs behind an open list or menu.
    expect(kitLayerOpen()).toBe(true);
    await escape();
    expect(here()).toBe("/settings/account");
    await waitFor(() => trigger.getAttribute("aria-expanded") === "false");
    await focus(trigger);
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("stays while an input method is composing, and where the page answered the key", async () => {
    await open("/settings/account");
    await focus(field(en.settingsPage.searchLabel));
    await escape({ isComposing: true });
    expect(here()).toBe("/settings/account");
    await focus(named("Answers"));
    await escape();
    expect(here()).toBe("/settings/account");
  });
});
