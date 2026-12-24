// @vitest-environment jsdom
/**
 * The pages under a page of Settings (library/setting/src/web/settings-pages.tsx), mounted in a
 * memory router: the archived chats, a theme of one's own, and those a contributed page brings.
 *
 * - Every one has the top of a category's page — its icon, its name — and says where it is in the
 *   bar over the page, with a link back to the category.
 * - A contributed page's sub-page has an address: a link opens it, the page's own way to it is a
 *   history entry, and back and forward go through it.
 * - What it keeps is there when it is come back to, and gone when someone else signs in.
 * - A finished one gives its place in the history to the page it is under.
 * - A name nobody contributed lands on the category; one that may still come waits.
 */
import { createElement as h, useState } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RouterProvider, createMemoryRouter, type DataRouter } from "react-router";
import type { SettingsPageProps } from "@prismshadow/penguin-web-plugin";
import { setContributedSections } from "@prismshadow/penguin-library-setting/web/contributed-sections";
import { keptFor } from "@prismshadow/penguin-library-setting/web/section-props";
import { setRunningServerModules, setServerModuleGates } from "../src/lib/module-gate";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { adminSettingsServer } from "./helpers/admin-settings";
import { button, click, mount, run, settle, unmountAll, waitFor } from "./helpers/dom";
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
const here = () => `${router.state.location.pathname}${router.state.location.hash}`;
const title = () => document.querySelector("h1")?.textContent;
const trail = () => document.querySelector('nav[data-slot="breadcrumb"]');

function Review({ openSubPage, kept, foot }: SettingsPageProps) {
  const [chosen, setChosen] = useState(() => (kept.get("chosen") as number | undefined) ?? 0);
  const choose = () => {
    kept.set("chosen", chosen + 1);
    setChosen(chosen + 1);
  };
  return h(
    "div",
    null,
    h("button", { onClick: choose }, "Choose"),
    h("button", { onClick: () => openSubPage(null) }, "Done"),
    `${chosen} chosen`,
    foot(chosen === 0 ? null : h("p", { id: "foot" }, "Delete")),
  );
}

function contribute(category = "conversations") {
  setContributedSections([
    {
      from: "AcmeWeb",
      data: {
        key: "acme",
        group: "personal",
        category,
        visibility: "everyone",
        icon: "hardDrive",
        order: 0,
      },
      code: {
        label: () => "Acme",
        Body: ({ openSubPage }: SettingsPageProps) =>
          h("button", { onClick: () => openSubPage("review") }, "Review Acme"),
        pages: {
          review: {
            label: () => "Acme review",
            info: () => "What goes.",
            icon: "broom",
            Body: Review,
          },
        },
      },
    },
  ]);
}

const REVIEW = "/settings/storage/acme/review";

beforeAll(() => setActiveStrings(en));
beforeEach(stubMatchMedia);
afterAll(() => {
  setActiveStrings(zh);
  vi.unstubAllGlobals();
});
afterEach(async () => {
  await unmountAll();
  setContributedSections([]);
  setRunningServerModules(null);
  setServerModuleGates(new Map());
  // Someone else: nothing kept by one test reaches the next.
  keptFor(null, "");
});

describe("the top of a page under a category", () => {
  it.each([
    ["/settings/storage/archived", "Archived chats", "Storage & backup"],
    ["/settings/appearance/customize", en.settings.customize.title, "Appearance"],
    [REVIEW, "Acme review", "Storage & backup"],
  ])("%s has an icon, its name and the way back", async (path, name, category) => {
    contribute();
    await open(path);
    await waitFor(() => title() === name);
    expect(document.querySelectorAll('[data-slot="settings-hero-media"] svg')).toHaveLength(1);
    expect(trail()?.textContent).toBe(`${category}${name}`);
    await click(trail()!.querySelector("a")!);
    await waitFor(() => title() === category);
    expect(trail()).toBeNull();
  });
});

describe("a contributed page's sub-page", () => {
  it("is a place: opened, left and come back to, as it was", async () => {
    contribute();
    await open("/settings/storage");
    await click(button("Review Acme"));
    await settle();
    expect(here()).toBe(REVIEW);
    expect(document.body.textContent).toContain("What goes.");
    await click(button("Choose"));
    await go(-1);
    expect(here()).toBe("/settings/storage");
    await go(1);
    expect(here()).toBe(REVIEW);
    expect(document.body.textContent).toContain("1 chosen");
  });

  it("keeps its foot in reach, outside what scrolls", async () => {
    contribute();
    await open(REVIEW);
    expect(document.querySelector("#foot")).toBeNull();
    await click(button("Choose"));
    const foot = document.querySelector("#foot")!;
    expect(foot.closest('[data-slot="page-frame"]')).toBeNull();
    expect(foot.closest("[data-settings-page]")).not.toBeNull();
    await click(document.querySelector('nav[data-slot="breadcrumb"] a')!);
    expect(document.querySelector("#foot")).toBeNull();
  });

  it("gives its place in the history to its page when it is done", async () => {
    contribute();
    await open(REVIEW);
    await click(button("Done"));
    await settle();
    expect(here()).toBe("/settings/storage#acme");
    await go(-1);
    expect(here()).toBe("/chat/abc");
  });

  it("lands on the category for a name nobody has", async () => {
    contribute();
    await open("/settings/storage/acme/gone");
    expect(here()).toBe("/settings/storage");
  });

  it("waits for a page whose module is not known to run yet", async () => {
    contribute();
    setServerModuleGates(new Map([["AcmeWeb", ["acme"]]]));
    await open(REVIEW);
    expect(here()).toBe(REVIEW);
    expect(title()).toBeUndefined();
    await run(() => setRunningServerModules(["acme"]));
    await waitFor(() => title() === "Acme review");
  });

  it("waits for its module on a page that has sub-pages of its own", async () => {
    contribute("sandbox");
    setServerModuleGates(new Map([["AcmeWeb", ["acme"]]]));
    await open("/settings/access/acme/review");
    expect(here()).toBe("/settings/access/acme/review");
    expect(title()).toBeUndefined();
    await run(() => setRunningServerModules(["acme"]));
    await waitFor(() => title() === "Acme review");
  });

  it("keeps nothing for someone else", () => {
    keptFor("ada", "acme").set("chosen", 2);
    expect(keptFor("ada", "acme").get("chosen")).toBe(2);
    expect(keptFor("mia", "acme").size).toBe(0);
    expect(keptFor("ada", "acme").size).toBe(0);
  });
});
