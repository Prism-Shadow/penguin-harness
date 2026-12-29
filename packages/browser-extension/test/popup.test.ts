/**
 * The toolbar popup: what it says about this tab, and what its one button does.
 *
 * - Given no paired server, it says so and offers to connect, which opens the settings page.
 * - Given an ordinary tab, it offers to hand the tab over; with several servers, to each by name.
 * - The main button belongs to a connected server; when none is, no button is filled.
 * - Given a tab an agent holds, the person takes control, and once they have it, hands it back.
 * - Given a page Chrome keeps to itself, it offers nothing.
 * - Given a connection another Chrome took over, Reconnect asks the worker for that server.
 * - The switch pauses every agent and lets them go on. While paused the popup still says how many
 *   tabs are handed over, and without a paired server the switch is there to end the pause.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionStatus, PairedServer } from "../src/storage.js";
import { stringsFor } from "../src/strings.js";
import { installChrome, type FakeChrome } from "./helpers/chrome.js";
import { openPage } from "./helpers/dom.js";

const copy = stringsFor("en");
const HOME = "https://ph.example.com";
const WORK = "https://work.example.com";
let fake: FakeChrome;
let sent: unknown[];
let tab: { id: number; url: string };

const paired = (origin: string): PairedServer => ({
  origin,
  label: new URL(origin).host,
  token: "t",
  extensionId: "bext_1",
  installId: null,
  user: { userId: "u_alice", displayName: null },
  serverVersion: "0.2.13",
  pairedAt: "2026-10-02T08:00:00.000Z",
});

async function connect(servers: Record<string, ConnectionStatus>): Promise<void> {
  await fake.local.set({ servers: Object.keys(servers).map(paired) });
  await fake.session.set({
    status: Object.fromEntries(
      Object.entries(servers).map(([origin, status]) => [origin, { status, label: origin }]),
    ),
  });
}

const handOver = () =>
  fake.session.set({
    tabSet: {
      tabs: { 7: { tabId: 7, server: HOME, windowId: 1, how: "user" } },
      groups: {},
      windows: [],
    },
  });

beforeEach(() => {
  fake = installChrome();
  sent = [];
  fake.onPageMessage = (message) => {
    sent.push(message);
    return { ok: true };
  };
  tab = { id: 7, url: "https://shop.example.com/" };
  chrome.tabs.query = (async () => [tab]) as unknown as typeof chrome.tabs.query;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the popup", () => {
  it("offers to connect while no server is paired", async () => {
    const opened = vi.fn();
    chrome.runtime.openOptionsPage = opened as unknown as typeof chrome.runtime.openOptionsPage;
    const popup = await openPage("popup");
    expect(popup.text()).toContain(copy.popupNotPaired);
    await popup.press(copy.popupPair);
    expect(opened).toHaveBeenCalledOnce();
  });

  it("hands this tab over, and takes it back", async () => {
    await connect({ [HOME]: "connected" });
    const popup = await openPage("popup");
    expect(popup.text()).toContain(copy.popupNotHandedOver);
    await popup.press(copy.popupAdd);
    await handOver();
    const after = await openPage("popup");
    expect(after.text()).toContain(copy.popupDriven("ph.example.com"));
    await after.press(copy.popupRelease);
    expect(sent).toEqual([
      { type: "adopt", tabId: 7, origin: HOME },
      { type: "give-back", tabId: 7 },
    ]);
  });

  it("names the servers when there are several", async () => {
    await connect({ [HOME]: "connected", [WORK]: "connected" });
    const popup = await openPage("popup");
    await popup.press(copy.popupAddTo("work.example.com"));
    expect(sent).toEqual([{ type: "adopt", tabId: 7, origin: WORK }]);
  });

  it("gives the main button to a server that is connected, and to none when none is", async () => {
    const main = async () => {
      const popup = await openPage("popup");
      return ["ph.example.com", "work.example.com"].filter((label) =>
        popup.control(copy.popupAddTo(label)).classList.contains("pk-button-variant-default"),
      );
    };
    await connect({ [HOME]: "replaced", [WORK]: "connected" });
    expect(await main()).toEqual(["work.example.com"]);
    await connect({ [HOME]: "replaced", [WORK]: "waiting" });
    expect(await main()).toEqual([]);
  });

  it("takes control of a tab an agent holds, and hands it back", async () => {
    await connect({ [HOME]: "connected" });
    await handOver();
    for (const [control, button, to] of [
      ["agent", copy.popupTakeControl, "user"],
      ["user", copy.popupHandBack, "agent"],
    ] as const) {
      sent.length = 0;
      await fake.session.set({ control: { 7: { control, allowWhileDriving: false } } });
      const popup = await openPage("popup");
      await popup.press(button);
      expect(sent).toEqual([{ type: "control", tabId: 7, to }]);
    }
  });

  it("offers nothing on a page Chrome keeps to itself", async () => {
    await connect({ [HOME]: "connected" });
    tab.url = "chrome://settings/";
    const popup = await openPage("popup");
    expect(popup.text()).toContain(copy.popupRestricted);
    expect(popup.has(copy.popupAdd)).toBe(false);
  });

  it("reconnects a server that another Chrome took over", async () => {
    await connect({ [HOME]: "replaced" });
    const popup = await openPage("popup");
    expect(popup.text()).toContain(copy.statusReplaced);
    await popup.press(copy.reconnect);
    expect(sent).toEqual([{ type: "reconnect", origin: HOME }]);
  });

  it("pauses every agent, and lets them go on", async () => {
    await connect({ [HOME]: "connected" });
    await handOver();
    const popup = await openPage("popup");
    await popup.press(copy.popupPause);
    expect(fake.local.data.paused).toBe(true);
    expect(popup.text()).toContain(copy.popupPaused(copy.popupTabs(1)));
    await popup.press(copy.popupPause);
    expect(fake.local.data.paused).toBe(false);
  });

  it("ends a pause that was left on when the last server went", async () => {
    await fake.local.set({ paused: true });
    const popup = await openPage("popup");
    expect(popup.has(copy.popupPair)).toBe(true);
    await popup.press(copy.popupPause);
    expect(fake.local.data.paused).toBe(false);
  });
});
