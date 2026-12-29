// @vitest-environment jsdom
/**
 * Going back and forward through Settings (library/setting/src/web/settings-scroll.ts), mounted in
 * a memory router: jsdom keeps the scroll position it is given, and lays nothing out.
 *
 * - A page come back to is where it was left; one opened anew, the same page included, is at its
 *   top.
 * - A page come back to that was opened on a row does not land on the row again.
 */
import { createElement as h } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { adminSettingsServer } from "./helpers/admin-settings";
import { mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

let router: DataRouter;

async function open(path: string) {
  adminSettingsServer();
  router = createMemoryRouter([{ path: "*", element: settingsTree() }], {
    initialEntries: ["/chat/abc"],
  });
  await mount(h(RouterProvider, { router }));
  await settle();
  await go(path);
}

const go = async (to: string | number) => {
  await run(() => void router.navigate(to as string));
  await settle();
};
const page = () => document.querySelector<HTMLElement>('[data-slot="page-frame"]')!;
const scrollTo = (top: number) =>
  run(() => {
    page().scrollTop = top;
    page().dispatchEvent(new Event("scroll"));
  });

/**
 * The rows landed on, in order. Each is lit as it is landed on, and the light goes out after a
 * moment of real time: on a busy machine before a test has looked. So a lighting is written down
 * when it happens.
 */
const landed: string[] = [];
const lightings = new MutationObserver((changes) => {
  for (const { target, oldValue } of changes) {
    if (oldValue === null) landed.push((target as HTMLElement).dataset.settingsAnchor!);
  }
});

describe("back and forward in Settings", () => {
  beforeAll(() => setActiveStrings(en));
  beforeEach(() => {
    stubMatchMedia();
    landed.length = 0;
    lightings.observe(document, {
      subtree: true,
      attributeFilter: ["data-highlight"],
      attributeOldValue: true,
    });
  });
  afterAll(() => {
    setActiveStrings(zh);
    vi.unstubAllGlobals();
  });
  afterEach(async () => {
    lightings.disconnect();
    await unmountAll();
  });

  it("returns to where each page was left, and opens one anew at its top", async () => {
    await open("/settings/general");
    await scrollTo(400);
    await go("/settings/chat");
    expect(page().scrollTop).toBe(0);
    await scrollTo(120);
    await go(-1);
    expect(page().scrollTop).toBe(400);
    await go(1);
    expect(page().scrollTop).toBe(120);
    await go("/settings/general");
    expect(page().scrollTop).toBe(0);
  });

  it("does not land on the row again on coming back to a page opened on one", async () => {
    await open("/settings/general#language");
    await waitFor(() => landed.length > 0);
    expect(landed).toEqual(["language"]);
    await scrollTo(300);
    await go("/settings/chat");
    await go(-1);
    expect(page().scrollTop).toBe(300);
    expect(landed).toEqual(["language"]);
  });
});
