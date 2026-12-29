// @vitest-environment jsdom
/**
 * Settings › Chat & notifications, against the fetch fake.
 *
 * - What the chosen way of sending while the Agent runs does is tied to its control.
 * - "Try it" shows one real notification and leaves the account's wish alone; a prompt without an
 *   answer and a notice the system did not show are each said on the row. In the desktop app the
 *   button then opens the system's settings.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createElement as h } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { readNotificationsEnabled, writeNotificationsEnabled } from "../src/lib/notification-pref";
import { setActiveStrings } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { adminSettingsServer } from "./helpers/admin-settings";
import { click, mount, settle, unmountAll, waitFor } from "./helpers/dom";
import { settingsTree, stubMatchMedia } from "./helpers/settings-tree";

async function open() {
  adminSettingsServer();
  const router = createMemoryRouter([{ path: "*", element: settingsTree() }], {
    initialEntries: ["/settings/chat"],
  });
  await mount(h(RouterProvider, { router }));
  await settle();
  await waitFor(() => row("send-mode") !== null);
}
const row = (anchor: string) =>
  document.querySelector<HTMLElement>(`[data-settings-anchor="${anchor}"]`)!;
const choice = (anchor: string, value: number) =>
  row(anchor).querySelectorAll<HTMLElement>('[role="radio"]')[value]!;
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

describe("sending while the Agent runs", () => {
  it("tells a screen reader what the chosen way does", async () => {
    await open();
    const said = () => {
      const ways = row("send-mode").querySelector('[role="radiogroup"]')!;
      return document.getElementById(ways.getAttribute("aria-describedby") ?? "")?.textContent;
    };
    const hints = [en.chat.steerModeSteerHint, en.chat.steerModeFollowUpHint];
    for (const [i, hint] of hints.entries()) {
      await click(choice("send-mode", i));
      expect(said()).toBe(hint);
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

  it("lets the desktop app try it, which alone hears of a refusal, and leads to the system's settings", async () => {
    const shown = system("granted");
    const openSettings = vi.fn();
    vi.stubGlobal("penguinNotices", {
      finished() {},
      onOpen: () => () => {},
      tryNotice: async () => false,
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
    await click(settings);
    expect(openSettings).toHaveBeenCalledOnce();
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
