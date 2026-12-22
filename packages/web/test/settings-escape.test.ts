// @vitest-environment jsdom
/**
 * Escape in Settings (library/setting/src/web/settings-escape.ts), with the sidebar beside the
 * page as the app draws them.
 *
 * - It leaves Settings from wherever the focus is: nothing focused, a category, a switch, a
 *   shortcut's recorder with its hint showing, a select's closed trigger, an empty text field.
 * - Text in a field keeps the key once: the search field clears first; a setting's field stays as
 *   it is and gives up the focus. The next press leaves.
 * - It leaves as well where a link put the focus: on a card's button, or in its filled field.
 * - An open list or menu takes the key and closes; the next press leaves.
 * - A key press an input method is composing with, and one something on the page answered, stay.
 */
import { act, createElement as h } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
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

/** Controls of the page beside Settings' own: a list and a menu that opens at once. */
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
    h(
      DropdownMenu,
      null,
      h(DropdownMenuTrigger, { "aria-label": "Menu" }, "Menu"),
      h(DropdownMenuContent, null, h(DropdownMenuItem, null, "One")),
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

  it("leaves with nothing focused", async () => {
    await open("/settings/users");
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves with the focus on a category of the sidebar", async () => {
    await open("/settings/users");
    await focus(document.querySelector<HTMLElement>('nav a[aria-current="page"]')!);
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves with the focus on a switch", async () => {
    await open("/settings/network");
    await waitFor(() => document.querySelector('[role="switch"]') !== null);
    await focus(document.querySelector<HTMLElement>('[role="switch"]')!);
    expect(document.activeElement?.getAttribute("role")).toBe("switch");
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves with the focus on a shortcut's recorder, its hint showing", async () => {
    await open("/settings/keyboard");
    const recorder = () =>
      document.querySelector<HTMLElement>(
        '[data-settings-anchor^="shortcut-"] button[aria-pressed]',
      );
    await waitFor(() => recorder() !== null);
    await focus(recorder()!);
    await waitFor(() => document.querySelector('[data-slot="tooltip-content"]') !== null);
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves with the focus on a select whose list is closed", async () => {
    await open("/settings/users");
    await focus(named("List"));
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves from the empty search field", async () => {
    await open("/settings/users");
    await focus(field(en.settingsPage.searchLabel));
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("clears the filled search field first, and leaves on the next press", async () => {
    await open("/settings/users");
    const search = field(en.settingsPage.searchLabel);
    await focus(search);
    await type(search, "proxy");
    await escape();
    expect(here()).toBe("/settings/users");
    expect(search.value).toBe("");
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves a setting's filled field first, its text kept, and Settings on the next press", async () => {
    await open("/settings/network");
    await waitFor(() => document.querySelector("input:enabled") !== null);
    const proxy = () => field(en.settings.proxyAddress);
    await waitFor(() => proxy().value !== "");
    const text = proxy().value;
    await focus(proxy());
    await escape();
    expect(here()).toBe("/settings/network");
    expect(proxy().value).toBe(text);
    expect(document.activeElement).toBe(document.body);
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it("leaves from a setting's empty field", async () => {
    await open("/settings/network");
    await waitFor(() => field(en.settings.proxyAddress).value !== "");
    await focus(field(en.settings.proxyAddress));
    await type(field(en.settings.proxyAddress), "");
    await escape();
    expect(here()).toBe("/chat/abc");
  });

  it.each([
    ["a card's button", "/settings/account#password", "button", 1],
    ["a card's filled field", "/settings/network#upload-max", "input", 2],
  ])("leaves after a link that focused %s", async (_, link, tag, presses) => {
    await open(link);
    await waitFor(() => document.activeElement?.matches(tag) === true);
    for (let i = 0; i < presses; i++) await escape();
    expect(here()).toBe("/chat/abc");
  });

  it.each(["List", "Menu"])(
    "closes an open %s first, and leaves on the next press",
    async (name) => {
      await open("/settings/users");
      const trigger = named(name);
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
      expect(here()).toBe("/settings/users");
      await waitFor(() => trigger.getAttribute("aria-expanded") === "false");
      await focus(trigger);
      await escape();
      expect(here()).toBe("/chat/abc");
    },
  );

  it("stays while an input method is composing, and where the page answered the key", async () => {
    await open("/settings/users");
    await focus(field(en.settingsPage.searchLabel));
    await escape({ isComposing: true });
    expect(here()).toBe("/settings/users");
    await focus(named("Answers"));
    await escape();
    expect(here()).toBe("/settings/users");
  });
});
