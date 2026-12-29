/**
 * The one way the unit tests open an extension page: `openPage("pair")` loads the page's real HTML
 * into a window of its own, in a browser whose language and light or dark setting the test
 * decides, and runs the page's bundled script in it, as Chrome does when it opens the page. What a
 * test reads and presses is what a person does: texts, buttons by their name, fields by their
 * label. Install `installChrome()` first; `vi.unstubAllGlobals()` in `afterEach` removes it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error jsdom ships no types; what the pages need of a window is written below.
import { JSDOM } from "jsdom";
import { bundlePages } from "../../scripts/pages.mjs";
import { userGesture } from "./chrome.js";

export interface FakePage {
  /** The `lang` the page set on its document. */
  readonly lang: string;
  /** Whether the page draws itself dark. */
  readonly dark: boolean;
  /** Everything the page says: its text, and its fields' placeholders and names. */
  text(): string;
  /** The button, switch or option with this name; it fails when the page has none. */
  control(name: string): HTMLElement;
  has(name: string): boolean;
  /** A click of the person's, and what it starts run to the end. */
  press(name: string): Promise<void>;
  /** Types into the field with this label. */
  type(label: string, text: string): void;
  /** The device turns dark or light. */
  setSystemDark(dark: boolean): Promise<void>;
}

const pagesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../pages");

/** The pages' scripts, bundled once for a test file as the build bundles them for Chrome. */
const scripts = new Map(
  (await bundlePages({ format: "iife", outdir: "test", logLevel: "error" })).outputFiles.map(
    (file) => [path.basename(file.path, ".js"), file.text],
  ),
);

/**
 * Opens an extension page in a browser whose language is `browserLanguage`, at the address's
 * query `search` (such as `?id=…`).
 */
export async function openPage(
  name: "pair" | "popup" | "consent",
  {
    browserLanguage = "en-US",
    search = "",
    dark = false,
  }: { browserLanguage?: string; search?: string; dark?: boolean } = {},
): Promise<FakePage> {
  const { window } = new JSDOM(readFileSync(path.join(pagesDir, `${name}.html`), "utf8"), {
    url: `https://extension.test/pages/${name}.html${search}`,
    pretendToBeVisual: true,
    runScripts: "outside-only",
  });
  const { document } = window;
  const system = Object.assign(new window.EventTarget(), { matches: dark });
  const none = Object.assign(new window.EventTarget(), { matches: false });
  const matchMedia = (query: string) => (query.includes("color-scheme: dark") ? system : none);
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const { chrome, fetch } = globalThis;
  Object.assign(window, {
    matchMedia,
    ResizeObserver: Observer,
    IntersectionObserver: Observer,
    // Chrome's own language is this browser's (the pages ask chrome.i18n for it).
    chrome: Object.create(chrome, {
      i18n: { value: { getUILanguage: () => browserLanguage } },
    }) as typeof chrome,
    fetch,
  });
  window.Element.prototype.getAnimations = () => [];
  window.Element.prototype.scrollIntoView = () => {};
  for (const [key, value] of Object.entries({
    language: browserLanguage,
    languages: [browserLanguage],
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.6723.58 Safari/537.36",
    platform: "Linux x86_64",
  }))
    Object.defineProperty(window.navigator, key, { value });
  window.eval(scripts.get(name)!);
  // The first draw waits for the person's choices and for what the page shows.
  const drawn = () => document.getElementById("root")!.childElementCount > 0;
  for (let i = 0; i < 200 && !drawn(); i++) await settled();
  await settled();

  const named = (element: Element): string => {
    const by = element.getAttribute("aria-labelledby");
    return (
      (by !== null && document.getElementById(by)?.textContent) ||
      element.getAttribute("aria-label") ||
      element.textContent ||
      ""
    ).trim();
  };
  const find = (label: string) =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "button, [role=switch], [role=radio], [role=option]",
      ),
    ]
      .filter((element) => element.closest("[hidden]") === null)
      .find((element) => named(element) === label);
  const control = (label: string) => {
    const found = find(label);
    if (found === undefined) throw new Error(`${name} has no control named “${label}”`);
    return found;
  };
  return {
    get lang() {
      return document.documentElement.lang;
    },
    get dark() {
      return document.documentElement.classList.contains("dark");
    },
    text() {
      const said = [document.body.textContent ?? ""];
      for (const element of document.querySelectorAll("[placeholder], [aria-label]"))
        said.push(
          element.getAttribute("placeholder") ?? "",
          element.getAttribute("aria-label") ?? "",
        );
      return said.join("\n");
    },
    control,
    has: (label) => find(label) !== undefined,
    async press(label) {
      const element = control(label);
      userGesture.active = true;
      try {
        for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"])
          element.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true }));
        element.click();
      } finally {
        userGesture.active = false;
      }
      await settled();
    },
    type(label, text) {
      const of = [...document.querySelectorAll("label")].find((l) => l.textContent === label);
      const field = document.getElementById(of?.htmlFor ?? "") as HTMLInputElement | null;
      if (field === null) throw new Error(`${name} has no field labelled “${label}”`);
      field.value = text;
    },
    async setSystemDark(next) {
      system.matches = next;
      system.dispatchEvent(new window.Event("change"));
      await settled();
    },
  };
}

/** Lets every storage read and render the last action started run to the end. */
export async function settled(): Promise<void> {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 4));
}
