// @vitest-environment jsdom
/**
 * Settings › Chat & notifications (settings-map.ts turned on), against the fetch fake.
 *
 * - The conversation on top follows the choices: how much of the work shows, the key that sends,
 *   the round button, the short tool names. It takes neither the keyboard nor the pointer.
 * - "Try it" shows one real notification and leaves the account's wish alone; a refusal, a prompt
 *   without an answer and a notice the system did not show are each said on the row. In the
 *   desktop app the button then opens the system's settings.
 * - The row for web links is there in the page's first frame, once the window knows its browser.
 * - The search finds the display by its name now and by the one it had, and where web links open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubEnv("VITE_NEW_SETTINGS", "1"));

import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { searchSettings } from "@prismshadow/penguin-library-setting/web/settings-search";
import { readNotificationsEnabled, writeNotificationsEnabled } from "../src/lib/notification-pref";
import { dispatchBrowser } from "../../../plugins/browser-automation/src/web/browser-store";
import { SETTINGS_PAGES } from "../src/lib/settings-map";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { adminSettingsServer } from "./helpers/admin-settings";
import { click, mount, run, settle, unmountAll, waitFor, waitForMotion } from "./helpers/dom";
import { rowsFor, viewer } from "./helpers/settings-search-rows";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

async function open() {
  adminSettingsServer();
  const router = createMemoryRouter([{ path: "*", element: settingsTree() }], {
    initialEntries: ["/settings/chat"],
  });
  await mount(h(RouterProvider, { router }));
  await settle();
  await waitFor(() => preview() !== null);
}
const preview = () => document.querySelector<HTMLElement>('[data-slot="chat-preview"]');
const row = (anchor: string) =>
  document.querySelector<HTMLElement>(`[data-settings-anchor="${anchor}"]`)!;
const choice = (anchor: string, value: number) =>
  row(anchor).querySelectorAll<HTMLElement>('[role="radio"]')[value]!;
const keys = () =>
  [...preview()!.querySelectorAll('[data-slot="kbd"]')].map((key) => key.textContent).join(" ");
const tryIt = () =>
  [...row("notifications").querySelectorAll("button")].find((b) => b.textContent === "Try it")!;

/** A system that answers `permission`, and then shows a notice, or fails to. */
function system(permission: NotificationPermission, then: "onshow" | "onerror" = "onshow") {
  const shown: { title: string; body: string | undefined }[] = [];
  class FakeNotification {
    static permission = permission;
    static requestPermission = async () => permission;
    onshow: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onclick: (() => void) | null = null;
    constructor(title: string, options?: NotificationOptions) {
      shown.push({ title, body: options?.body });
      queueMicrotask(() => this[then]?.());
    }
    close() {}
  }
  vi.stubGlobal("Notification", FakeNotification);
  return shown;
}

beforeEach(() => {
  setActiveStrings(en);
  stubMatchMedia();
  localStorage.clear();
});
afterEach(async () => {
  await unmountAll();
  writeNotificationsEnabled(false);
  vi.unstubAllGlobals();
});

describe("the conversation on top", () => {
  it("shows as much of the work as chosen", async () => {
    await open();
    const command = () => preview()!.textContent!.includes("penguin: stable 0.3.0");
    const thinking = () => preview()!.textContent!.includes("Homebrew has the package");
    await click(choice("activity-display", 2));
    await waitFor(() => command() && thinking());
    await click(choice("activity-display", 0));
    await waitFor(() => !command() && !thinking());
    expect(choice("activity-display", 0).getAttribute("aria-checked")).toBe("true");
  });

  it("follows the key that sends, the round button and the short names", async () => {
    await open();
    await click(choice("send-shortcut", 0));
    expect(keys()).toBe("Enter");
    await click(choice("send-shortcut", 1));
    expect(keys()).toMatch(/^(⌘|Ctrl) Enter$/);

    const ball = () =>
      preview()!.querySelector('[data-slot="floating-ball"]')!.closest(".opacity-0") === null;
    const before = ball();
    await click(row("launcher").querySelector<HTMLElement>('[role="switch"]')!);
    expect(ball()).toBe(!before);

    await click(choice("activity-display", 1));
    const short = () => preview()!.textContent!.includes(en.chat.toolAliases["exec_command"]!);
    const was = short();
    await click(row("tool-aliases").querySelector<HTMLElement>('[role="switch"]')!);
    await waitFor(() => short() === !was);
  });

  it("is a picture: nothing in it takes the keyboard or the pointer", async () => {
    await open();
    expect(preview()!.getAttribute("role")).toBe("img");
    for (const control of preview()!.querySelectorAll("button, a, textarea")) {
      expect(control.closest("[inert]")).not.toBeNull();
    }
  });
});

describe("trying a notification", () => {
  it("shows the one a finished task sends and leaves the wish alone", async () => {
    const shown = system("granted");
    await open();
    await click(tryIt());
    await waitFor(() => row("notifications").textContent!.includes("Sent."));
    expect(shown).toEqual([
      { title: en.notify.taskCompleteTitle, body: en.notify.taskCompleteBody("Install guide") },
    ]);
    expect(readNotificationsEnabled()).toBe(false);
  });

  it("offers no try while the system refuses, and says why, until it no longer does", async () => {
    system("denied");
    await open();
    expect(tryIt().getAttribute("aria-disabled")).toBe("true");
    expect(row("notifications").textContent).toContain("Your browser blocks them");
    system("granted");
    await run(() => window.dispatchEvent(new Event("focus")));
    expect(tryIt().getAttribute("aria-disabled")).not.toBe("true");
  });

  it("drops an old answer once the system refuses", async () => {
    system("granted");
    await open();
    await click(tryIt());
    await waitFor(() => row("notifications").textContent!.includes("Sent."));
    system("denied");
    await run(() => window.dispatchEvent(new Event("focus")));
    expect(row("notifications").textContent).not.toContain("Sent.");
    expect(row("notifications").textContent).toContain("Your browser blocks them");
  });

  it("lets the desktop app try it, which alone hears of a refusal, and leads to the system's settings", async () => {
    const shown = system("granted");
    const openSettings = vi.fn();
    let took = false;
    const tryNotice = vi.fn(async () => took);
    vi.stubGlobal("penguinNotices", {
      finished() {},
      onOpen: () => () => {},
      tryNotice,
      openSettings,
    });
    await open();
    // Nothing is known of the system before a try.
    expect(row("notifications").textContent).not.toContain("This device allows");
    await click(tryIt());
    await waitFor(() => row("notifications").textContent!.includes("didn’t show it"));
    expect(shown).toEqual([]);
    expect(tryIt()).toBeUndefined();
    const settings = [...row("notifications").querySelectorAll("button")].find(
      (b) => b.textContent === "Open system settings",
    )!;
    // Turning notifications on does not make the refusal untrue, nor does a look at the settings.
    const refused = () => row("notifications").textContent!.includes("didn’t show it");
    await click(row("notifications").querySelector<HTMLElement>('[role="switch"]')!);
    expect(readNotificationsEnabled()).toBe(true);
    expect(refused()).toBe(true);
    await click(settings);
    expect(openSettings).toHaveBeenCalledOnce();
    expect(refused()).toBe(true);
    // It stands when the reader comes back to the page, and a second refusal offers the settings again.
    await unmountAll();
    await open();
    expect(refused()).toBe(true);
    await click(tryIt());
    await waitFor(() => tryIt() === undefined);
    await click(
      [...row("notifications").querySelectorAll("button")].find(
        (b) => b.textContent === "Open system settings",
      )!,
    );
    took = true;
    await click(tryIt());
    await waitFor(() => row("notifications").textContent!.includes("Sent."));
  });

  it("shows that it waits after a second, and takes one press at a time", async () => {
    system("granted");
    let answer!: (took: boolean) => void;
    const tryNotice = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    vi.stubGlobal("penguinNotices", { finished() {}, onOpen: () => () => {}, tryNotice });
    await open();
    const button = tryIt();
    await click(button);
    await click(button);
    expect(tryNotice).toHaveBeenCalledOnce();
    expect(button.textContent).toBe("Try it");
    await waitForMotion(() => button.textContent === "Trying…");
    await run(() => answer(true));
    await waitFor(() => row("notifications").textContent!.includes("Sent."));
    expect(button.textContent).toBe("Try it");
  });

  it("hears an answer that comes after the reader left the page and came back", async () => {
    system("granted");
    const answers: ((took: boolean) => void)[] = [];
    const tryNotice = vi.fn(() => new Promise<boolean>((resolve) => answers.push(resolve)));
    vi.stubGlobal("penguinNotices", { finished() {}, onOpen: () => () => {}, tryNotice });
    const refused = () => row("notifications").textContent!.includes("didn’t show it");
    await open();
    await click(tryIt());
    await unmountAll();
    await open();
    // Still the same try: a second press starts no other, whose answer the first could overrule.
    await click(row("notifications").querySelector("button")!);
    expect(tryNotice).toHaveBeenCalledOnce();
    await run(() => answers[0]!(false));
    await waitFor(refused);
    // One that comes while the reader is away is there on the next visit.
    await click(tryIt());
    await run(() => answers[1]!(true));
    await waitFor(() => !refused());
    await click(tryIt());
    await unmountAll();
    await run(() => answers[2]!(false));
    await open();
    expect(refused()).toBe(true);
    await click(tryIt());
    await run(() => answers[3]!(true));
    await waitFor(() => !refused());
  });

  it("says that a prompt got no answer only while one was shown", async () => {
    system("granted");
    const said = () => row("notifications").textContent!.includes("got no answer");
    const toggle = () => row("notifications").querySelector<HTMLElement>('[role="switch"]')!;
    await open();
    await click(toggle());
    // Taken back in the browser's settings: no prompt of ours is open.
    system("default");
    await run(() => window.dispatchEvent(new Event("focus")));
    expect(said()).toBe(false);
    await click(toggle());
    await waitFor(said);
  });

  it("keeps the last answer until the next one, and the keyboard's place when refused", async () => {
    system("granted");
    await open();
    await click(tryIt());
    await waitFor(() => row("notifications").textContent!.includes("Sent."));
    system("denied");
    tryIt().focus();
    await click(tryIt());
    await waitFor(() => row("notifications").textContent!.includes("blocks them"));
    expect(document.activeElement).toBe(tryIt());
  });

  for (const [what, permission, then, said] of [
    ["the prompt gets no answer", "default", "onshow", "got no answer"],
    ["the system does not show it", "granted", "onerror", "didn’t show it"],
  ] as const) {
    it(`says so when ${what}`, async () => {
      system(permission, then);
      await open();
      await click(tryIt());
      await waitFor(() => row("notifications").textContent!.includes(said));
    });
  }
});

describe("the search", () => {
  it("finds the display by its name and by the one it had", () => {
    const context = {
      viewer: { isAdmin: false, sessionVia: "password" as const },
      categories: SETTINGS_PAGES.filter((page) => page !== "server"),
    };
    for (const query of [
      "how much of the work",
      "reasoning display",
      "过程显示多少",
      "思考显示方式",
    ]) {
      expect(searchSettings(query, context)[0]?.to, query).toBe("/settings/chat#activity-display");
    }
  });
  it("finds where web links open, only where the app can open them itself", () => {
    const here = viewer(false, "desktop");
    const found = () => searchSettings("Open links in", here, rowsFor(here)).map((r) => r.to);
    expect(found()).toEqual([]);
    dispatchBrowser({ type: "supported", supported: true });
    expect(found()).toEqual(["/settings/chat#browser-links"]);
    dispatchBrowser({ type: "supported", supported: false });
  });
});
