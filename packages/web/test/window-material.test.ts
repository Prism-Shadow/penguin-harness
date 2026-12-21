// @vitest-environment jsdom
/**
 * The macOS material behind the sidebar, as the app window asks the desktop shell for it
 * (web-app/window-material.ts). The shell is faked at its one edge, the bridge its preload hands
 * the page; a theme pack's opt-in is the kit token `--sidebar-vibrant` on the root, and the system
 * appearance is the page's media queries.
 *
 * - Given a theme that gives the sidebar a translucent fill, the page asks the shell for the
 *   material, and marks <html> `data-vibrancy` once the shell says it is on — never before.
 * - Given the shell then drops the material (the system's "Reduce transparency"), the mark goes.
 * - Given a theme whose sidebar stays opaque (`none`), the page asks for no material and nothing is
 *   marked, even if the shell reports it on.
 * - Given the app turns dark while the system is light, or "Reduce transparency" is set, the page
 *   withdraws its request.
 * - Given an older shell without the material calls, or no shell, nothing is marked.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { mountAppWindow } from "./helpers/app-window";
import { run, unmountAll, waitFor } from "./helpers/dom";

const root = () => document.documentElement;

/** The shell's bridge with the material calls; `report` plays the shell's answer. */
function fakeShell({ material = true }: { material?: boolean } = {}) {
  const asked: boolean[] = [];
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
  });
  return {
    asked,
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

  it("is not asked for, nor marked, where the theme keeps the sidebar opaque", async () => {
    themeFill("none");
    const shell = fakeShell();
    await mountAppWindow();
    await waitFor(() => shell.asked.length > 0);
    await shell.report(true);
    expect(shell.asked).not.toContain(true);
    expect(root().hasAttribute("data-vibrancy")).toBe(false);
  });

  it("is withdrawn once the app is dark while the system is light", async () => {
    themeFill("rgb(13 14 16 / 0.6)");
    const shell = fakeShell();
    await mountAppWindow();
    await waitFor(() => shell.asked.at(-1) === true);
    fakeSystem({ dark: false });
    await run(() => root().classList.add("dark"));
    await waitFor(() => shell.asked.at(-1) === false);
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
