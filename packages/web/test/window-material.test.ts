// @vitest-environment jsdom
/**
 * The macOS material behind the sidebar, as the app window asks the desktop shell for it
 * (web-app/window-material.ts): only where the theme has a translucent fill, marked only once the
 * shell says that it is on, withdrawn under "Reduce transparency", and never with an older shell. The
 * shell is faked at its one edge, the bridge its preload hands the page.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { mountAppWindow } from "./helpers/app-window";
import { run, unmountAll, waitFor } from "./helpers/dom";

const root = () => document.documentElement;

/** The shell's bridge with the material calls; `report` plays the shell's answer. */
function fakeShell({
  material = true,
  appearance = false,
}: { material?: boolean; appearance?: boolean } = {}) {
  const asked: boolean[] = [];
  const modes: string[] = [];
  let vibrant = false;
  const listeners = new Set<(on: boolean) => void>();
  vi.stubGlobal("penguinWindow", {
    platform: "darwin",
    bandHeight: 36,
    isMaximized: () => false,
    onMaximizedChange: () => () => undefined,
    minimize: () => undefined,
    toggleMaximize: () => undefined,
    close: () => undefined,
    ...(material
      ? {
          setVibrancy: (on: boolean) => asked.push(on),
          isVibrant: () => vibrant,
          onVibrancyChange: (listener: (on: boolean) => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        }
      : {}),
    ...(appearance ? { setAppearance: (mode: string) => modes.push(mode) } : {}),
  });
  return {
    asked,
    modes,
    report: (on: boolean) =>
      run(() => {
        vibrant = on;
        for (const listener of listeners) listener(on);
      }),
  };
}

/** The system's appearance as the page's media queries answer it. */
function fakeSystem({ dark = false, reducedTransparency = false } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches:
      (query.includes("prefers-color-scheme: dark") && dark) ||
      (query.includes("prefers-reduced-transparency") && reducedTransparency),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function themeFill(value: string) {
  root().style.setProperty("--sidebar-vibrant", value);
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
  root().style.removeProperty("--sidebar-vibrant");
  root().classList.remove("dark");
  localStorage.clear();
});

describe("the sidebar's material", () => {
  it("is asked for where the theme has a fill, and marked only once the shell has it", async () => {
    themeFill("rgb(236 238 240 / 0.6)");
    const shell = fakeShell();
    await mountAppWindow();
    await waitFor(() => shell.asked.length > 0);
    expect(shell.asked.at(-1)).toBe(true);
    expect(root().hasAttribute("data-vibrancy")).toBe(false);

    await shell.report(true);
    expect(root().hasAttribute("data-vibrancy")).toBe(true);
    await shell.report(false);
    expect(root().hasAttribute("data-vibrancy")).toBe(false);
  });

  it("is withdrawn under Reduce transparency", async () => {
    themeFill("rgb(236 238 240 / 0.6)");
    const shell = fakeShell();
    await mountAppWindow();
    await waitFor(() => shell.asked.at(-1) === true);
    fakeSystem({ reducedTransparency: true });
    // Any repaint of the theme reads the system's appearance again.
    await run(() => root().setAttribute("data-accent", "ocean"));
    await waitFor(() => shell.asked.at(-1) === false);
    root().removeAttribute("data-accent");
  });

  it("marks nothing with an older shell", async () => {
    themeFill("rgb(236 238 240 / 0.6)");
    fakeShell({ material: false });
    await mountAppWindow();
    await waitFor(() => document.querySelector('[data-slot="window-nav"]') !== null);
    expect(root().hasAttribute("data-vibrancy")).toBe(false);
  });
});
