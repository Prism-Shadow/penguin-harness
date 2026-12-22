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
 * - Given a shell that takes the app's mode as the window's appearance, the page reports its mode,
 *   and keeps the material when the app is dark while the system is light (the material is dark
 *   too then).
 * - Given another window of the app changes the mode, this page follows and reports it.
 * - Given a shell without that call, the app turning dark while the system is light withdraws the
 *   request; so does "Reduce transparency" with either shell.
 * - Given an older shell without the material calls, or no shell, nothing is marked.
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

  it("is not asked for, nor marked, where the theme keeps the sidebar opaque", async () => {
    themeFill("none");
    const shell = fakeShell();
    await mountAppWindow();
    await waitFor(() => shell.asked.length > 0);
    await shell.report(true);
    expect(shell.asked).not.toContain(true);
    expect(root().hasAttribute("data-vibrancy")).toBe(false);
  });

  it("follows the app's mode where the shell takes it as the window's", async () => {
    themeFill("rgb(13 14 16 / 0.6)");
    localStorage.setItem("penguin.theme", "dark");
    fakeSystem({ dark: false });
    const shell = fakeShell({ appearance: true });
    await mountAppWindow();
    await waitFor(() => shell.modes.length > 0);
    expect(shell.modes.at(-1)).toBe("dark");
    await run(() => root().classList.add("dark"));
    await waitFor(() => shell.asked.length > 0);
    expect(shell.asked).not.toContain(false);
    expect(shell.asked.at(-1)).toBe(true);
  });

  it("reports a mode another window of the app chose", async () => {
    themeFill("rgb(248 249 250 / 0.8)");
    localStorage.setItem("penguin.theme", "light");
    fakeSystem({ dark: true });
    const shell = fakeShell({ appearance: true });
    await mountAppWindow();
    await waitFor(() => shell.modes.at(-1) === "light");
    // Another window writes the shared store; this one hears it as a `storage` event.
    localStorage.setItem("penguin.theme", "system");
    await run(() => window.dispatchEvent(new StorageEvent("storage", { key: "penguin.theme" })));
    await waitFor(() => shell.modes.length > 1);
    expect(shell.modes.at(-1)).toBe("system");
  });

  it("is withdrawn once the app is dark while the system is light, with an older shell", async () => {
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
