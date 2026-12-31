// @vitest-environment jsdom
/**
 * A sub-page a contributed page brings (library/setting/src/web/settings-pages.tsx), mounted in a
 * memory router.
 *
 * - It has an address: the page's own way to it is a history entry, and back and forward go
 *   through it. What it keeps is there when it is come back to, and gone when someone else signs in.
 * - One whose module is not known to run yet waits.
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

function Review({ kept }: SettingsPageProps) {
  const [chosen, setChosen] = useState(() => (kept.get("chosen") as number | undefined) ?? 0);
  const choose = () => {
    kept.set("chosen", chosen + 1);
    setChosen(chosen + 1);
  };
  return h("div", null, h("button", { onClick: choose }, "Choose"), `${chosen} chosen`);
}

function contribute() {
  setContributedSections([
    {
      from: "AcmeWeb",
      data: {
        key: "acme",
        group: "personal",
        category: "conversations",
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

  it("waits for a page whose module is not known to run yet", async () => {
    contribute();
    setServerModuleGates(new Map([["AcmeWeb", ["acme"]]]));
    await open(REVIEW);
    expect(here()).toBe(REVIEW);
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
