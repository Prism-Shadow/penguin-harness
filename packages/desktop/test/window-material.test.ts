/**
 * An app window's macOS material and traffic lights, as its page drives them.
 *
 * - Given macOS, the window opens filled with its page's colour in the app's mode, without the
 *   material; on any other platform it is built with neither.
 * - Given its page comes on screen, the material comes behind it and the fill goes. What the page
 *   asked for before that counts, and it is told the material is there, so its first frame is the
 *   one it keeps; a mode it chose by then changes the fill. A page that asks for nothing (the one
 *   that says the app did not load) gets no material.
 * - Given a load fails in a window that shows the material, the window is filled again until a page
 *   is on screen that asks for the material; the error page never does. A page that reloads and asks
 *   for what it had changes nothing.
 * - Given the page asks for the material off, the window drops it, gets an opaque fill and the
 *   page is told; asked on again, it comes back and the page is told. Asking again for what the
 *   shell last set changes nothing and tells nothing.
 * - Given "Reduce transparency" turns on while the material is shown, the material goes and the
 *   page is told; turned off again, it comes back because the page still wants it.
 * - Given the page asks for the material on Windows or Linux, nothing happens.
 * - Given the page reports its light/dark choice, the app's appearance takes it and it is kept for
 *   the next launch; the window's own fill follows the new mode while the material is off. A value
 *   that is not a mode, or the same one again, or one from another page changes nothing.
 * - Given a loaded page that never reports (an older server's), the app goes back to the system's
 *   appearance after a grace, and the next launch starts in it, so the page changes colour once
 *   and not at every launch; the next page to report is heard. A page that reported, before or
 *   after its load ended, is never let go.
 * - Given the page says where its top row is centred, the traffic lights move there; a centre
 *   that is not a number, not positive or past any row is ignored, and so is any centre off macOS.
 *   The place is kept for the next window.
 * - Given two windows of the app, each page drives its own window's material and lights, either
 *   may report the mode, and a change of the system's setting or of the mode reaches both; with
 *   the first window closed the second still does all of it.
 * - Given a message from a page of no window of the app, nothing happens to any window, the
 *   refusal is logged and the question is answered `false`.
 */
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPEARANCE_REPORT_GRACE_MS,
  WINDOW_FILL,
  WINDOW_MATERIAL_CHANNEL,
  gpuCompositingOn,
  installWindowMaterial,
  materialWindowOptions,
} from "../src/window-material.js";
import type { MaterialEvent, MaterialIpc, MaterialWindow } from "../src/window-material.js";
import { trafficLightPosition } from "../src/title-bar.js";

function fakeWindow() {
  const window = {
    calls: [] as unknown[][],
    sent: [] as Array<[string, unknown]>,
    destroyed: false,
    webContents: {
      send: (channel: string, value: unknown) => window.sent.push([channel, value]),
    },
    isDestroyed: () => window.destroyed,
    setVibrancy: (type: "sidebar" | null) => window.calls.push(["setVibrancy", type]),
    setBackgroundColor: (color: string) => window.calls.push(["setBackgroundColor", color]),
    setWindowButtonPosition: (position: { x: number; y: number } | null) =>
      window.calls.push(["setWindowButtonPosition", position]),
  };
  return window satisfies MaterialWindow;
}

function fakeAppearance({ reduced = false, systemDark = false } = {}) {
  const listeners: Array<() => void> = [];
  let source: "light" | "dark" | "system" = "system";
  const appearance = {
    prefersReducedTransparency: reduced,
    get shouldUseDarkColors() {
      return source === "system" ? systemDark : source === "dark";
    },
    get themeSource() {
      return source;
    },
    set themeSource(next) {
      source = next;
      // Electron's nativeTheme announces a themeSource change with `updated`.
      for (const listener of listeners) listener();
    },
    on: (_event: "updated", listener: () => void) => listeners.push(listener),
    update(reduced: boolean) {
      appearance.prefersReducedTransparency = reduced;
      for (const listener of listeners) listener();
    },
  };
  return appearance;
}

function setup(
  platform: NodeJS.Platform,
  options: {
    reduced?: boolean;
    gpuCompositing?: boolean;
    systemDark?: boolean;
    /** The pages of both windows are on screen already; what that did to them is cleared. */
    painted?: boolean;
  } = {},
) {
  const window = fakeWindow();
  const second = fakeWindow();
  const appearance = fakeAppearance(options);
  const on = new Map<string, (event: MaterialEvent, ...args: unknown[]) => void>();
  const handle = new Map<string, (event: MaterialEvent) => unknown>();
  const ipc: MaterialIpc = {
    on: (channel, listener) => on.set(channel, listener),
    handle: (channel, listener) => handle.set(channel, listener),
  };
  const log: string[] = [];
  const remembered: string[] = [];
  const rows: number[] = [];
  const lifecycle = installWindowMaterial(
    ipc,
    () => [window, second],
    appearance,
    platform,
    (line) => log.push(line),
    () => options.gpuCompositing ?? true,
    (appearance) => remembered.push(appearance),
    (centerY) => rows.push(centerY),
  );
  const page = window.webContents;
  if (options.painted !== false)
    for (const each of [window, second]) {
      on.get(WINDOW_MATERIAL_CHANNEL.setVibrancy)?.({ sender: each.webContents }, true);
      lifecycle.painted(each);
      each.calls.length = 0;
      each.sent.length = 0;
    }
  return {
    window,
    second,
    appearance,
    log,
    remembered,
    rows,
    lifecycle,
    send: (channel: string, sender: unknown, ...args: unknown[]) =>
      on.get(channel)?.({ sender }, ...args),
    invoke: (channel: string, sender: unknown) => handle.get(channel)?.({ sender }),
    page,
  };
}

const changes = (window: ReturnType<typeof fakeWindow>) =>
  window.sent.filter(([channel]) => channel === WINDOW_MATERIAL_CHANNEL.vibrancyChanged);

describe("materialWindowOptions", () => {
  it("opens a macOS window filled in the app's mode, with no material yet", () => {
    for (const mode of ["light", "dark"] as const)
      expect(materialWindowOptions("darwin", mode === "dark")).toEqual({
        visualEffectState: "followWindow",
        backgroundColor: WINDOW_FILL[mode],
      });
  });

  it("sets nothing off macOS", () => {
    expect(materialWindowOptions("win32", false)).toEqual({});
    expect(materialWindowOptions("linux", false)).toEqual({});
  });
});

describe("installWindowMaterial: the material", () => {
  it("waits for the page to be on screen, and says it is there", () => {
    const { window, lifecycle, send, invoke, page } = setup("darwin", { painted: false });
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    expect(window.calls).toEqual([["setBackgroundColor", WINDOW_FILL.light]]);
    expect(changes(window)).toEqual([]);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(true);
    lifecycle.painted(window);
    expect(window.calls.slice(1)).toEqual([
      ["setVibrancy", "sidebar"],
      ["setBackgroundColor", "#00000000"],
    ]);
    expect(changes(window)).toEqual([[WINDOW_MATERIAL_CHANNEL.vibrancyChanged, true]]);
  });

  it("stays away from a page that asks for nothing, and comes to the next one that does", () => {
    const { window, lifecycle, appearance, send, invoke, page } = setup("darwin", {
      painted: false,
    });
    lifecycle.painted(window);
    appearance.update(false);
    expect(window.calls).toEqual([["setBackgroundColor", WINDOW_FILL.light]]);
    expect(changes(window)).toEqual([]);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(true);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    expect(window.calls.slice(1)).toEqual([
      ["setVibrancy", "sidebar"],
      ["setBackgroundColor", "#00000000"],
    ]);
  });

  it("goes when a load fails, and comes back once a page is on screen that asks", () => {
    const { window, second, lifecycle, send, invoke, page } = setup("darwin");
    lifecycle.failed(window);
    // The error page is on screen, and another page takes its place.
    lifecycle.painted(window);
    lifecycle.replaced(window);
    expect(window.calls).toEqual([
      ["setVibrancy", null],
      ["setBackgroundColor", WINDOW_FILL.light],
    ]);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(true);
    window.calls.length = 0;
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    expect(window.calls).toEqual([]);
    lifecycle.painted(window);
    expect(window.calls).toEqual([
      ["setVibrancy", "sidebar"],
      ["setBackgroundColor", "#00000000"],
    ]);
    expect(changes(window)).toEqual([[WINDOW_MATERIAL_CHANNEL.vibrancyChanged, true]]);
    expect(second.calls).toEqual([]);
  });

  it("stays through a reload that works", () => {
    const { window, lifecycle, send, page } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    window.calls.length = 0;
    lifecycle.replaced(window);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    lifecycle.painted(window);
    expect(window.calls).toEqual([]);
  });

  it("stays away from the error page, which asks for nothing", () => {
    const { window, lifecycle } = setup("darwin");
    lifecycle.failed(window);
    lifecycle.painted(window);
    expect(window.calls).toEqual([
      ["setVibrancy", null],
      ["setBackgroundColor", WINDOW_FILL.light],
    ]);
  });

  it("stays away from a page that wanted none before it was on screen", () => {
    const { window, lifecycle, send, page } = setup("darwin", { painted: false });
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, false);
    lifecycle.painted(window);
    expect(window.calls).not.toContainEqual(["setVibrancy", "sidebar"]);
    expect(window.calls.at(-1)).toEqual(["setBackgroundColor", WINDOW_FILL.light]);
  });

  it("fills a waiting window in the mode its page chooses", () => {
    const { window, send, page } = setup("darwin", { painted: false });
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "dark");
    expect(window.calls).toEqual([["setBackgroundColor", WINDOW_FILL.dark]]);
  });

  it("drops the material when the page asks, and brings it back, telling the page each time", () => {
    const { window, send, invoke, page } = setup("darwin");
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(true);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, false);
    expect(window.calls).toEqual([
      ["setVibrancy", null],
      ["setBackgroundColor", "#ffffff"],
    ]);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(false);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    expect(window.calls.slice(2)).toEqual([
      ["setVibrancy", "sidebar"],
      ["setBackgroundColor", "#00000000"],
    ]);
    expect(changes(window)).toEqual([
      [WINDOW_MATERIAL_CHANNEL.vibrancyChanged, false],
      [WINDOW_MATERIAL_CHANNEL.vibrancyChanged, true],
    ]);
  });

  it("changes the window once when the page asks for the same thing twice", () => {
    const { window, send, page } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, false);
    window.calls.length = 0;
    window.sent.length = 0;
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    expect(window.calls.filter(([call]) => call === "setVibrancy")).toEqual([
      ["setVibrancy", "sidebar"],
    ]);
    expect(changes(window)).toEqual([[WINDOW_MATERIAL_CHANNEL.vibrancyChanged, true]]);
  });

  it("follows Reduce transparency as it changes, and comes back while the page wants it", () => {
    const { window, appearance, send, invoke, page } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    window.sent.length = 0;
    appearance.update(true);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(false);
    appearance.update(false);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(true);
    expect(changes(window).map(([, on]) => on)).toEqual([false, true]);
  });

  it("grants no material under Reduce transparency", () => {
    const { window, send, invoke, page } = setup("darwin", { reduced: true });
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(false);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(false);
    expect(window.calls).not.toContainEqual(["setVibrancy", "sidebar"]);
  });

  it.each(["win32", "linux"] as const)("does nothing on %s", (platform) => {
    const { window, send, invoke, page } = setup(platform);
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, true);
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, page, 30);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, page)).toBe(false);
    expect(window.calls).toEqual([]);
    expect(window.sent).toEqual([]);
  });
});

describe("installWindowMaterial: the appearance", () => {
  it("takes the page's mode as the app's appearance and keeps it", () => {
    const { appearance, send, page, remembered } = setup("darwin", { systemDark: true });
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "light");
    expect(appearance.themeSource).toBe("light");
    expect(appearance.shouldUseDarkColors).toBe(false);
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "system");
    expect(appearance.themeSource).toBe("system");
    expect(remembered).toEqual(["light", "system"]);
  });

  it("refills the window in the new mode while the material is off", () => {
    const { window, send, page } = setup("darwin", { systemDark: true });
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, page, false);
    expect(window.calls).toContainEqual(["setBackgroundColor", WINDOW_FILL.dark]);
    window.calls.length = 0;
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "light");
    expect(window.calls).toEqual([["setBackgroundColor", "#ffffff"]]);
  });

  it("fills a window with the page's colour in the theme a browser starts in", () => {
    const tokens = fs.readFileSync(
      new URL("../../ui/src/themes/modern/tokens.css", import.meta.url),
      "utf8",
    );
    const dark = tokens.slice(tokens.indexOf(":root.dark {"));
    expect(/--ui-shell-main-bg: (#[0-9a-f]{6});/.exec(tokens)?.[1]).toBe(WINDOW_FILL.light);
    expect(dark).toContain("--ui-shell-main-bg: var(--ui-canvas);");
    expect(/--ui-canvas: (#[0-9a-f]{6});/.exec(dark)?.[1]).toBe(WINDOW_FILL.dark);
  });

  it("ignores a value that is no mode, the same mode again, and another page", () => {
    const { appearance, send, page, remembered, log } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "sepia");
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "system");
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, { send: () => undefined }, "dark");
    expect(appearance.themeSource).toBe("system");
    expect(remembered).toEqual([]);
    expect(log.length).toBe(1);
  });
});

describe("installWindowMaterial: a page that does not report its mode", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("gets the system's appearance back after the grace, now and at the next launch", () => {
    const { appearance, lifecycle, remembered } = setup("darwin", { systemDark: true });
    appearance.themeSource = "light";
    lifecycle.navigated();
    lifecycle.loaded();
    vi.advanceTimersByTime(APPEARANCE_REPORT_GRACE_MS - 1);
    expect(appearance.themeSource).toBe("light");
    vi.advanceTimersByTime(1);
    expect(appearance.themeSource).toBe("system");
    expect(remembered).toEqual(["system"]);
  });

  it("does not outlast the next page that reports, and keeps what it says", () => {
    const { appearance, lifecycle, send, page, remembered } = setup("darwin");
    appearance.themeSource = "dark";
    lifecycle.loaded();
    vi.advanceTimersByTime(APPEARANCE_REPORT_GRACE_MS);
    lifecycle.navigated();
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "light");
    lifecycle.loaded();
    vi.advanceTimersByTime(APPEARANCE_REPORT_GRACE_MS * 2);
    expect(appearance.themeSource).toBe("light");
    expect(remembered).toEqual(["system", "light"]);
  });

  it("is not a page that reported before its load ended, or during the grace", () => {
    for (const early of [true, false]) {
      const { appearance, lifecycle, send, page } = setup("darwin");
      lifecycle.navigated();
      if (early) send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "dark");
      lifecycle.loaded();
      if (!early) send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "dark");
      vi.advanceTimersByTime(APPEARANCE_REPORT_GRACE_MS * 2);
      expect(appearance.themeSource).toBe("dark");
    }
  });
});

describe("installWindowMaterial: the traffic lights", () => {
  it("moves the lights to the centre of the page's top row, and keeps the place", () => {
    const { window, send, page, rows } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, page, 36);
    expect(window.calls).toEqual([["setWindowButtonPosition", trafficLightPosition(36)]]);
    expect(rows).toEqual([36]);
  });

  it.each([["40"], [Number.NaN], [0], [-4], [10_000]])("ignores a centre of %s", (centerY) => {
    const { window, send, page, rows } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, page, centerY);
    expect(window.calls).toEqual([]);
    expect(rows).toEqual([]);
  });
});

describe("installWindowMaterial: a second window of the app", () => {
  it("drives its own material and lights, and leaves the other window's alone", () => {
    const { window, second, send, invoke } = setup("darwin");
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, second.webContents, false);
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, second.webContents, 36);
    expect(second.calls).toEqual([
      ["setVibrancy", null],
      ["setBackgroundColor", "#ffffff"],
      ["setWindowButtonPosition", trafficLightPosition(36)],
    ]);
    expect(changes(second).map(([, on]) => on)).toEqual([false]);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, second.webContents)).toBe(false);
    expect(window.calls).toEqual([]);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, window.webContents)).toBe(true);
  });

  it("reports the mode for the app, also once the first window is closed", () => {
    const { window, second, appearance, send, remembered, log } = setup("darwin", {
      systemDark: true,
    });
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, window.webContents, "light");
    window.destroyed = true;
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, second.webContents, "system");
    expect(appearance.themeSource).toBe("system");
    expect(appearance.shouldUseDarkColors).toBe(true);
    expect(remembered).toEqual(["light", "system"]);
    expect(log).toEqual([]);
  });

  it("follows the mode and Reduce transparency with the first", () => {
    const { window, second, appearance, send, page } = setup("darwin");
    appearance.update(true);
    for (const each of [window, second]) {
      expect(changes(each).map(([, on]) => on)).toEqual([false]);
      each.calls.length = 0;
    }
    send(WINDOW_MATERIAL_CHANNEL.setAppearance, page, "dark");
    for (const each of [window, second])
      expect(each.calls).toEqual([["setBackgroundColor", WINDOW_FILL.dark]]);
  });
});

describe("installWindowMaterial: who may drive it", () => {
  it("refuses another page, logs it, and answers its question false", () => {
    const { window, send, invoke, log } = setup("darwin");
    const stranger = { send: () => undefined };
    send(WINDOW_MATERIAL_CHANNEL.setVibrancy, stranger, false);
    send(WINDOW_MATERIAL_CHANNEL.placeButtons, stranger, 30);
    expect(invoke(WINDOW_MATERIAL_CHANNEL.isVibrant, stranger)).toBe(false);
    expect(window.calls).toEqual([]);
    expect(log.length).toBeGreaterThan(0);
  });
});

describe("GPU compositing", () => {
  it("reads the feature status: only an enabled one composites on the GPU", () => {
    for (const on of ["enabled", "enabled_force", "enabled_on", "enabled_readback", undefined])
      expect(gpuCompositingOn(on)).toBe(true);
    for (const off of [
      "disabled_software",
      "disabled_off",
      "unavailable_software",
      "unavailable_off",
    ])
      expect(gpuCompositingOn(off)).toBe(false);
  });

  it("tells the app's own pages, and only them, whether the GPU composites", () => {
    const software = setup("darwin", { gpuCompositing: false });
    expect(software.invoke(WINDOW_MATERIAL_CHANNEL.gpuCompositing, software.page)).toBe(false);
    expect(software.invoke(WINDOW_MATERIAL_CHANNEL.gpuCompositing, {})).toBe(true);
    const gpu = setup("linux");
    expect(gpu.invoke(WINDOW_MATERIAL_CHANNEL.gpuCompositing, gpu.page)).toBe(true);
  });
});
