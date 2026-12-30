/** @vitest-environment jsdom */
/**
 * Background settings, through the same provider and controls the Appearance page uses.
 *
 * - Given a saved picture, changing display, alignment and transparency survives a remount.
 * - Given a saved picture, removing it restores the plain background and stays removed on reload.
 * - Given a saved picture, choosing one of the app's or none keeps it; removing it is its own step.
 * - Given the place's nine points, up and down go by a row and stop at the edge.
 * - Given a saved picture, the transcript's pinned heads show it laid as the window's own layer is.
 * - Given a saved picture, the app's window lies on it; without one it has no such layer.
 * - Given refused storage writes, changing or removing the background preserves the saved state and reports why.
 * - Given damaged settings or unsafe image data, opening Appearance uses safe defaults without writing.
 * - Given blocked storage, Appearance still opens without a custom background.
 * - Given a non-image or an oversized file, choosing it preserves the existing picture and reports the supported format.
 * - Given a decoder failure, choosing a picture releases the temporary URL and keeps the existing background.
 * - Given a valid image, choosing it stores a locally encoded image and reveals the controls.
 */
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackgroundControls } from "@prismshadow/penguin-library-setting/web/background-controls";
import {
  BACKGROUND_IMAGE_KEY,
  BACKGROUND_SETTINGS_KEY,
  BackgroundProvider,
  backgroundStyle,
  pinnedHeadsRule,
  useBackground,
} from "../src/state/background";
import { S } from "../src/lib/strings";
import { mountAppWindow } from "./helpers/app-window";
import { fakeBrowserImage } from "./helpers/browser-image";
import { button, click, field, mount, pickFile, type, unmountAll, waitFor } from "./helpers/dom";
import { blockedStorage, stubLocalStorage } from "./helpers/storage";

const picture = "data:image/png;base64,aW1hZ2U=";
const nextPicture = "data:image/webp;base64,bmV3aW1hZ2U=";
function Appearance() {
  const { image, settings, setImage, setSettings } = useBackground();
  return h(
    "div",
    null,
    image !== null &&
      h("div", { "data-wallpaper-layer": "", style: backgroundStyle(image, settings) }),
    h(BackgroundControls, { setImage, setSettings, undone: 0 }),
  );
}
const wallpaper = () => document.querySelector<HTMLElement>("[data-wallpaper-layer]");
const render = () => mount(h(BackgroundProvider, null, h(Appearance)));

function storedPicture(settings?: string) {
  const store = stubLocalStorage();
  store.setItem(BACKGROUND_IMAGE_KEY, picture);
  if (settings !== undefined) store.setItem(BACKGROUND_SETTINGS_KEY, settings);
  return store;
}
const named = (node: Element) =>
  (node.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim() ||
  node.getAttribute("aria-label") ||
  node.textContent?.trim();
/** A choice by its name, whichever kind of group it stands in. */
const choice = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((el) => named(el) === name)!;
const chosen = (name: string) => choice(name).getAttribute("aria-checked") === "true";
const photoInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

it("the app's window lies on the picture, and on none without one", async () => {
  storedPicture('{"transparency":35}');
  await mountAppWindow();
  expect(document.querySelector(".ui-shell[data-wallpaper]")).not.toBeNull();
  expect(wallpaper()?.style.backgroundImage).toContain(picture);
  expect(wallpaper()?.style.opacity).toBe("0.65");
  await unmountAll();
  localStorage.clear();
  await mountAppWindow();
  expect(document.querySelector(".ui-shell")).not.toBeNull();
  expect(wallpaper()).toBeNull();
});

describe("background choices", () => {
  it("keeps display, alignment and transparency after reopening", async () => {
    storedPicture();
    const page = await render();
    for (const mode of ["contain", "original", "tile", "cover"] as const) {
      await click(choice(S.settings.background.modes[mode]));
      expect(wallpaper()?.style.backgroundRepeat).toBe(mode === "tile" ? "repeat" : "no-repeat");
      expect(wallpaper()?.style.backgroundSize).toBe(
        ["tile", "original"].includes(mode) ? "auto" : mode,
      );
    }
    await click(choice(S.settings.background.modes.tile));
    await click(choice(S.settings.background.positions["right bottom"]));
    await type(field(S.settings.background.transparency), "35");
    expect(wallpaper()?.style.opacity).toBe("0.65");
    await page.unmount();
    await render();
    expect(wallpaper()?.style.backgroundImage).toContain(picture);
    expect(wallpaper()?.style.backgroundRepeat).toBe("repeat");
    expect(wallpaper()?.style.backgroundPosition).toBe("right bottom");
    expect(field(S.settings.background.transparency).value).toBe("35");
  });

  it("lays the picture under the transcript's pinned heads as the window's own layer lies", () => {
    const settings = {
      mode: "tile",
      position: "right bottom",
      transparency: 35,
      picture: "own",
    } as const;
    const rule = pinnedHeadsRule(picture, settings);
    const layer = backgroundStyle(picture, settings);
    expect(rule).toContain(
      `background: ${layer.backgroundImage} right bottom / auto repeat fixed; opacity: ${layer.opacity};`,
    );
  });

  it("restores the plain background and keeps the picture removed on reload", async () => {
    storedPicture();
    const page = await render();
    await click(button(S.settings.background.remove));
    expect(wallpaper()).toBeNull();
    expect(document.querySelector('input[type="range"]')).toBeNull();
    await page.unmount();
    await render();
    expect(wallpaper()).toBeNull();
    expect(button(S.settings.background.choose)).toBeDefined();
  });

  it("shows a picture of the app's and keeps the reader's own beside it", async () => {
    const store = storedPicture();
    const page = await render();
    await click(choice(S.settings.background.builtin.dunes));
    await waitFor(
      () => wallpaper()?.style.backgroundImage.includes("/backgrounds/dunes.webp") === true,
    );
    expect(store.getItem(BACKGROUND_IMAGE_KEY)).toBe(picture);
    await page.unmount();
    await render();
    expect(chosen(S.settings.background.builtin.dunes)).toBe(true);
    await click(choice(S.settings.background.none));
    expect(wallpaper()).toBeNull();
    await click(choice(S.settings.background.own));
    expect(wallpaper()?.style.backgroundImage).toContain(picture);
  });

  it("shows the last of two pictures chosen quickly", async () => {
    stubLocalStorage();
    await render();
    await click(choice(S.settings.background.builtin.ice));
    await click(choice(S.settings.background.none));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(wallpaper()).toBeNull();
    expect(chosen(S.settings.background.none)).toBe(true);
  });

  it("removes the reader's own without taking away the app's picture that shows", async () => {
    const store = storedPicture(JSON.stringify({ picture: "ice" }));
    await render();
    await click(button(S.settings.background.remove));
    expect(store.getItem(BACKGROUND_IMAGE_KEY)).toBeNull();
    expect(wallpaper()?.style.backgroundImage).toContain("/backgrounds/ice.webp");
  });

  it("moves the picture's place by the arrows as the nine points lie", async () => {
    storedPicture();
    await render();
    const press = async (key: string) => {
      const at = document.querySelector(
        '[data-slot="radio-group"] [aria-label][aria-checked="true"]',
      )!;
      await act(async () => {
        at.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      });
    };
    await press("ArrowDown");
    expect(wallpaper()?.style.backgroundPosition).toBe("center bottom");
    await press("ArrowDown");
    expect(wallpaper()?.style.backgroundPosition).toBe("center bottom");
    await press("ArrowUp");
    expect(wallpaper()?.style.backgroundPosition).toBe("center center");
  });

  it("preserves the image and controls when storage refuses a change", async () => {
    const store = storedPicture();
    await render();
    vi.spyOn(store, "setItem").mockImplementation(() => {
      throw new DOMException("Full", "QuotaExceededError");
    });
    vi.spyOn(store, "removeItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    await type(field(S.settings.background.transparency), "10");
    expect(field(S.settings.background.transparency).value).toBe("80");
    await click(button(S.settings.background.remove));
    expect(wallpaper()?.style.backgroundImage).toContain(picture);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      S.settings.background.storageError,
    );
  });

  it.each([
    "{broken",
    "null",
    JSON.stringify({ mode: "invalid", position: "invalid", transparency: "invalid" }),
    JSON.stringify({ transparency: 200 }),
  ])("opens safely with damaged settings %s", async (settings) => {
    const store = storedPicture(settings);
    store.setItem(BACKGROUND_IMAGE_KEY, "https://example.com/tracker.png");
    const writes = vi.spyOn(store, "setItem");
    await render();
    expect(wallpaper()).toBeNull();
    expect(writes).not.toHaveBeenCalled();
  });

  it("opens when local storage is blocked", async () => {
    stubLocalStorage(blockedStorage());
    await render();
    expect(button(S.settings.background.choose)).toBeDefined();
    expect(wallpaper()).toBeNull();
  });

  it.each(["wrong-type", "too-large"])(
    "rejects a %s file without replacing the image",
    async (kind) => {
      storedPicture();
      await render();
      const file = new File(["image"], "image.png", {
        type: kind === "wrong-type" ? "text/plain" : "image/png",
      });
      if (kind === "too-large") Object.defineProperty(file, "size", { value: 21 * 1024 * 1024 });
      await pickFile(photoInput(), file);
      expect(wallpaper()?.style.backgroundImage).toContain(picture);
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        S.settings.background.fileError,
      );
    },
  );

  it("releases a failed image decode and retains the current background", async () => {
    storedPicture();
    const browser = fakeBrowserImage({ decodes: false, blobUrl: "blob:failed" });
    await render();
    await pickFile(photoInput(), new File(["broken"], "photo.png", { type: "image/png" }));
    await waitFor(() => document.querySelector('[role="alert"]') !== null);
    expect(browser.revoked).toContain("blob:failed");
    expect(wallpaper()?.style.backgroundImage).toContain(picture);
  });

  it("encodes a chosen picture locally and reveals the controls", async () => {
    const store = stubLocalStorage();
    fakeBrowserImage({ width: 4000, height: 2000, encoded: nextPicture, blobUrl: "blob:photo" });
    await render();
    await pickFile(photoInput(), new File(["picture"], "photo.png", { type: "image/png" }));
    await waitFor(() => wallpaper() !== null);
    expect(store.getItem(BACKGROUND_IMAGE_KEY)).toBe(nextPicture);
    expect(field(S.settings.background.transparency).value).toBe("80");
  });
});
