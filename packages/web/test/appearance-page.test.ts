// @vitest-environment jsdom
/**
 * Settings → Appearance (library/setting, appearance-page.tsx) with its way back.
 *
 * - The preview is one named picture: its words follow every choice, and nothing in it takes focus.
 * - Each choice by pictures is a radio group, named, with one option checked.
 * - The size's slider has the five sizes for steps and says them by name.
 * - Undo is off until something changes, puts back everything changed since the page was opened and
 *   nothing else, and is off again after.
 * - The sidebar's transparency has its row only while the macOS material is there; it is this
 *   device's, and Undo puts it back too.
 */
import { createElement as h, useState } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { THEME_STORAGE_KEYS } from "@prismshadow/penguin-kit/boot";
import { AppearancePage } from "@prismshadow/penguin-library-setting/web/appearance-page";
import { remember, toRestore } from "@prismshadow/penguin-library-setting/web/lib/look-undo";
import { SettingsNavigationProvider } from "@prismshadow/penguin-library-setting/web/settings-navigation";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { AuthProvider } from "../src/state/auth";
import { BackgroundProvider } from "../src/state/background";
import { LocaleProvider } from "../src/state/locale";
import { ThemeProvider, useTheme } from "../src/state/theme";
import { ADMIN_ME } from "./helpers/admin-settings";
import { button, click, mount, run, unmountAll, waitFor, waitForMotion } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import { SignedIn } from "./helpers/signed-in";

const T = en.settings;
const stored = (key: keyof typeof THEME_STORAGE_KEYS) =>
  localStorage.getItem(THEME_STORAGE_KEYS[key]);

/** The page with the pane's bar over it, which is where Undo stands. */
function Pane() {
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const at = {
    open: () => undefined,
    has: () => true,
    trail: { category: "appearance" as const, slot: null },
    actions,
    foot: null,
  };
  return h(
    SettingsNavigationProvider,
    { value: at },
    h("header", { ref: setActions }),
    h(AppearancePage),
    h(Elsewhere),
  );
}

/** The same setting changed by something else than the page, as an account's sync does. */
function Elsewhere() {
  const { setFontCjk } = useTheme();
  return h("button", { "aria-label": "elsewhere", onClick: () => setFontCjk("system") });
}

async function open() {
  localStorage.setItem("penguin.prefsImported", "1");
  stubFetch((req) => {
    if (req.path === "/api/me") return json(ADMIN_ME);
    if (req.path === "/api/me/prefs") return json({ prefs: {} });
    if (req.path === "/api/me/drafts") return json({ drafts: {}, states: {} });
    if (req.path === "/api/themes") return json({ themes: [] });
    return apiError(404, "not_found");
  });
  const page = h(BackgroundProvider, null, h(SignedIn, null, h(MemoryRouter, null, h(Pane))));
  await mount(h(LocaleProvider, null, h(AuthProvider, null, h(ThemeProvider, null, page))));
  await waitFor(() => document.querySelector("[role=radiogroup]") !== null);
}

const words = (ids: string | null) =>
  (ids ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
const group = (name: string) =>
  [...document.querySelectorAll("[role=radiogroup]")].find(
    (el) => words(el.getAttribute("aria-labelledby")) === name,
  )!;
const options = (name: string) => [...group(name).querySelectorAll("[role=radio]")];
const optionName = (radio: Element) => words(radio.getAttribute("aria-labelledby"));
const pick = (name: string, option: string) =>
  click(options(name).find((radio) => optionName(radio) === option)!);
const preview = () => document.querySelector("[data-slot=appearance-preview]")!;
const undo = () => button(T.undoChanges);

describe("the Appearance page", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  beforeEach(() => {
    localStorage.setItem("penguin.lang", "en");
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
    document.head.innerHTML = "";
  });

  it("shows the app as one named picture that follows every choice and takes no focus", async () => {
    await open();
    expect(preview().getAttribute("role")).toBe("img");
    const said = (dark: boolean, theme: string) =>
      T.preview.describe({ theme, dark, accent: T.accentNames.neutral!, size: "M" });
    expect(preview().getAttribute("aria-label")).toBe(said(false, "Frost"));
    expect(preview().querySelectorAll("button, textarea, a").length).toBeGreaterThan(0);
    for (const el of preview().querySelectorAll("button, textarea, a, [tabindex]")) {
      expect(el.closest("[inert]")).not.toBeNull();
    }
    await pick(T.theme, "Console");
    await pick(T.colorMode, T.themeDark);
    expect(preview().getAttribute("aria-label")).toBe(said(true, "Console"));
  });

  it("offers the modes, the faces and the terminal's colours by pictures, one checked in each", async () => {
    await open();
    for (const [name, first] of [
      [T.colorMode, T.themeLight],
      [T.fontLatin, T.fontFollowTheme],
      [T.fontCjk, T.fontFollowTheme],
      [T.fontMono, T.fontFollowTheme],
      [T.terminalTheme, T.followAppTheme],
    ] as const) {
      expect(optionName(options(name)[0]!), name).toContain(first);
      const checked = options(name).filter((o) => o.getAttribute("aria-checked") === "true");
      expect(checked, name).toHaveLength(1);
    }
    await pick(T.terminalTheme, T.themeDark);
    expect(localStorage.getItem("penguin.terminal.theme")).toBe("dark");
  });

  it("has a step for each text size and says the size by name", async () => {
    await open();
    const range = document.querySelector<HTMLInputElement>(
      `[data-settings-anchor=text-size] input[type=range]`,
    )!;
    expect([range.min, range.max, range.step]).toEqual(["0", "4", "1"]);
    expect(range.getAttribute("aria-label")).toBe(T.fontSize);
    expect(range.getAttribute("aria-valuetext")).toBe("M");
  });

  it("puts back what was changed here since it was opened, and nothing that came from elsewhere", async () => {
    await open();
    expect(undo().getAttribute("aria-disabled")).toBe("true");
    await pick(T.theme, "Console");
    await pick(T.theme, "Doodle");
    await pick(T.colorMode, T.themeDark);
    await click(button("elsewhere"));
    expect(undo().getAttribute("aria-disabled")).not.toBe("true");
    await click(undo());
    expect(document.documentElement.dataset.theme).toBe("modern");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(stored("fontCjk")).toBe("system");
    expect(undo().getAttribute("aria-disabled")).toBe("true");
  });

  it("sets the sidebar's transparency on this device, only over the macOS material", async () => {
    const root = document.documentElement;
    const shell = document.body.appendChild(document.createElement("div"));
    shell.className = "pk-app-shell";
    const painted = () => shell.style.getPropertyValue("--sidebar-held");
    const range = () =>
      document.querySelector<HTMLInputElement>(
        `[data-settings-anchor=sidebar-transparency] input[type=range]`,
      );
    await open();
    expect(range()).toBeNull();
    await run(() => root.setAttribute("data-vibrancy", ""));
    expect(range()!.getAttribute("aria-label")).toBe(T.sidebarClarity.title);
    expect(range()!.getAttribute("aria-valuetext")).toBe(T.sidebarClarity.default);
    expect(painted()).toBe("");
    const press = (key: string) =>
      run(() => range()!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
    // A theme that is nearly opaque by itself: the whole way is the clear side.
    expect(range()!.value).toBe("0");
    await press("End");
    expect(range()!.getAttribute("aria-valuetext")).toBe("100%");
    await waitForMotion(() => localStorage.getItem("penguin.sidebarClarity") !== null);
    expect(painted()).toBe("1");
    expect(localStorage.getItem("penguin.sidebarClarity")).toBe("100");
    await click(undo());
    // One with a weaker tint has both sides.
    await run(() => root.style.setProperty("--sidebar-vibrant", "rgba(207, 224, 210, 0.45)"));
    expect(range()!.value).toBe("50");
    expect(range()!.getAttribute("aria-valuetext")).toBe(T.sidebarClarity.default);
    await press("Home");
    expect(range()!.getAttribute("aria-valuetext")).toBe(T.sidebarClarity.opaque);
    await waitForMotion(() => localStorage.getItem("penguin.sidebarClarity") !== null);
    expect(painted()).toBe("-1");
    expect(localStorage.getItem("penguin.sidebarClarity")).toBe("0");
    await click(undo());
    expect(range()!.getAttribute("aria-valuetext")).toBe(T.sidebarClarity.default);
    expect(painted()).toBe("0");
    expect(localStorage.getItem("penguin.sidebarClarity")).toBeNull();
    await run(() => root.style.removeProperty("--sidebar-vibrant"));
    expect(range()!.value).toBe("0");
    // Under a picture, or in a theme that keeps the sidebar opaque, the mark goes, and the row.
    await run(() => root.removeAttribute("data-vibrancy"));
    expect(range()).toBeNull();
  });

  it("is off again once a choice is changed back by hand", async () => {
    await open();
    await pick(T.colorMode, T.themeDark);
    expect(undo().getAttribute("aria-disabled")).not.toBe("true");
    await pick(T.colorMode, T.followSystem);
    expect(undo().getAttribute("aria-disabled")).toBe("true");
  });
});

describe("the record of how a look was", () => {
  const look = { theme: "a", picture: { opacity: 20, mode: "cover" } };

  it("keeps the first value of a thing changed more than once", () => {
    const first = remember({}, "theme", look);
    expect(remember(first, "theme", { ...look, theme: "b" })).toEqual({ theme: "a" });
  });

  it("asks for what differs now, comparing a picture's settings by value", () => {
    const before = { theme: "a", picture: look.picture };
    expect(toRestore(before, { ...look, theme: "b" })).toEqual({ theme: "a" });
    expect(toRestore(before, { theme: "a", picture: { ...look.picture } })).toEqual({});
    const moved = { theme: "a", picture: { ...look.picture, opacity: 30 } };
    expect(toRestore(before, moved)).toEqual({ picture: look.picture });
  });
});
