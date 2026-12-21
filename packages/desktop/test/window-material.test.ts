/**
 * The main window's traffic lights, as its page places them.
 *
 * - Given the page says where its top row is centred, the traffic lights move there; a centre
 *   that is not a number, not positive or past any row is ignored, and so is any centre off macOS.
 * - Given a message from a page other than the main window's, nothing happens to the window and
 *   the refusal is logged.
 */
import { describe, expect, it } from "vitest";
import { WINDOW_MATERIAL_CHANNEL, installWindowMaterial } from "../src/window-material.js";
import type { MaterialEvent, MaterialIpc, MaterialWindow } from "../src/window-material.js";
import { trafficLightPosition } from "../src/title-bar.js";

function fakeWindow() {
  const window = {
    calls: [] as unknown[][],
    destroyed: false,
    webContents: { send: () => undefined },
    isDestroyed: () => window.destroyed,
    setWindowButtonPosition: (position: { x: number; y: number } | null) =>
      window.calls.push(["setWindowButtonPosition", position]),
  };
  return window satisfies MaterialWindow;
}

function setup(platform: NodeJS.Platform) {
  const window = fakeWindow();
  const on = new Map<string, (event: MaterialEvent, ...args: unknown[]) => void>();
  const ipc: MaterialIpc = {
    on: (channel, listener) => on.set(channel, listener),
    handle: () => undefined,
  };
  const log: string[] = [];
  installWindowMaterial(ipc, () => window, platform, (line) => log.push(line));
  return {
    window,
    log,
    page: window.webContents,
    send: (channel: string, sender: unknown, ...args: unknown[]) =>
      on.get(channel)?.({ sender }, ...args),
  };
}

describe("installWindowMaterial: the traffic lights", () => {
  it("moves the lights to the centre of the page's top row", () => {
    const { window, send, page } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, page, 36);
    expect(window.calls).toEqual([["setWindowButtonPosition", trafficLightPosition(36)]]);
  });

  it.each([["40"], [Number.NaN], [0], [-4], [10_000]])("ignores a centre of %s", (centerY) => {
    const { window, send, page } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, page, centerY);
    expect(window.calls).toEqual([]);
  });

  it.each(["win32", "linux"] as const)("does nothing on %s", (platform) => {
    const { window, send, page } = setup(platform);
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, page, 30);
    expect(window.calls).toEqual([]);
  });

  it("refuses another page and logs it", () => {
    const { window, send, log } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, { send: () => undefined }, 30);
    expect(window.calls).toEqual([]);
    expect(log.length).toBeGreaterThan(0);
  });
});
