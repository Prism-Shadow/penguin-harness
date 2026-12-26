/** @vitest-environment jsdom */
/**
 * A workbench page's frame grants pointer lock only to a page that asks for it
 * (`renderer.iframe.pointerLock`): an ordinary page's sandbox stays as it was.
 * A visible local page can open its Project's Models. Other origins, unrelated frames,
 * background workbenches and workbenches on another machine cannot navigate the host.
 * A new version of the page waits while the page holds words that aren't saved.
 */
import { createElement as h, Fragment, type ReactElement } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { AppWindow } from "../app-window";
import { WorkbenchFrame } from "@prismshadow/penguin-library-workbench/web/workbenches/workbench-frame";
import { LocaleProvider, S, ThemeProvider, UnsavedPrompt } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
  run,
  unmountAll,
  type Mounted,
} from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(async () => {
  await unmountAll();
});

/** The Support page's frame. */
function Location() {
  return h("output", null, useLocation().pathname);
}

function view(
  uiRev: string,
  pointerLock?: true,
  machineId: string | null = null,
  shown = true,
): ReactElement {
  return h(
    LocaleProvider,
    null,
    h(
      MemoryRouter,
      null,
      h(Location),
      h(
        ThemeProvider,
        null,
        h(AppWindow, {
          shown,
          children: h(WorkbenchFrame, {
            agentId: "default_agent",
            projectId: "project",
            tab: {
              tabId: "support/main",
              workbenchId: "support",
              key: "main",
              title: "Support",
              src: "/support",
              pointerLock,
              machineId,
              name: "Support",
              version: null,
              revision: "current",
              uiRev,
              error: null,
            },
          }),
        }),
      ),
    ),
  );
}

function frame(
  pointerLock?: true,
  machineId: string | null = null,
  shown = true,
): Promise<Mounted> {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  return mount(view("ui", pointerLock, machineId, shown));
}

it("permits pointer lock only for a workbench tab that requests it", async () => {
  await frame();
  const flags = () => document.querySelector("iframe")!.getAttribute("sandbox")!.split(" ");
  const ordinary = flags();
  expect(ordinary).not.toContain("allow-pointer-lock");
  await unmountAll();
  await frame(true);
  expect(flags()).toEqual([...ordinary, "allow-pointer-lock"]);
});

function openSettings(source: Window, origin = window.location.origin) {
  return run(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source,
        origin,
        data: { type: "penguin:open-model-settings", id: "setup" },
      }),
    ),
  );
}

it("only the visible local frame opens Models for its Project", async () => {
  await frame();
  const source = document.querySelector("iframe")!.contentWindow!;
  const page = () => document.querySelector("output")!.textContent;
  await openSettings(window);
  await openSettings(source, "https://outside.example");
  expect(page()).toBe("/");
  await openSettings(source);
  expect(page()).toBe("/models");
  expect(localStorage.getItem("penguin.lastProjectId")).toBe("project");
});

it.each([
  ["background", null, false],
  ["remote", "machine", true],
] as const)(
  "a %s workbench receives a refusal and stays on its page",
  async (_kind, machine, shown) => {
    await frame(undefined, machine, shown);
    const source = document.querySelector("iframe")!.contentWindow!;
    const reply = vi.spyOn(source, "postMessage");
    await openSettings(source);
    expect(document.querySelector("output")!.textContent).toBe("/");
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ id: "setup", error: expect.any(String) }),
      "*",
    );
  },
);

function say(unsaved: boolean) {
  return run(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source: document.querySelector("iframe")!.contentWindow,
        origin: window.location.origin,
        data: { type: "penguin:unsaved", unsaved },
      }),
    ),
  );
}
const version = () =>
  new URL(document.querySelector("iframe")!.src, window.location.origin).searchParams.get("rev");
const offered = () => document.querySelector('[data-slot="alert-banner"]') !== null;

it("shows a new version of the page at once, but not over words that aren't saved", async () => {
  const page = await frame();
  await page.rerender(view("two"));
  expect([version(), offered()]).toEqual(["two", false]);

  await say(true);
  const before = document.querySelector("iframe");
  await page.rerender(view("three"));
  expect([version(), offered()]).toEqual(["two", true]);
  expect(document.querySelector("iframe")).toBe(before);

  await say(false);
  expect([version(), offered()]).toEqual(["three", false]);
});

it("asks before it gives up the words for the new version, and takes the newest", async () => {
  const both = (uiRev: string) => h(Fragment, null, view(uiRev), h(UnsavedPrompt));
  const page = await frame();
  await page.rerender(both("one"));
  await say(true);
  await page.rerender(both("two"));
  await click(button(S.workbenches.reload));
  await click(button(S.common.keepEditing));
  expect([version(), offered()]).toEqual(["one", true]);

  await page.rerender(both("three"));
  await click(button(S.workbenches.reload));
  await click(button(S.common.discard));
  expect([version(), offered()]).toEqual(["three", false]);
  // Its words went with it, also where a version that held some comes back.
  await page.rerender(both("one"));
  expect([version(), offered()]).toEqual(["one", false]);
  await page.rerender(both("two"));
  expect([version(), offered()]).toEqual(["two", false]);
});
