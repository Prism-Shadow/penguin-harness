/**
 * Fills on a custom background, measured where only a browser can: the computed colours of the
 * framed app (`app.html`), with the background seeded the way a user's browser holds it (the
 * frame's `wallpaper` params write the two storage keys) and the conversation's notices raised
 * (`notices=1`). The approval conversation then holds a user bubble, a tool call waiting on
 * approval in its card, the initial-password banner across the content pane and the
 * context-window notice over the message box.
 *
 * - Given a background, in each theme, the image is drawn under the shell, and the sidebar, the
 *   user bubble, both notices and the approval card let it through: translucent, never clear and
 *   never an opaque plate over it. (The message box is opaque over it.)
 * - Given no background, the bubble is opaque, a gray for the theme's own accent.
 * - Given a background and reduced transparency, the sidebar, the bubble and the notices are
 *   opaque.
 * - Given a background, a toast in Frost floats outside the shell on its own opaque surface.
 *
 * Each case is one page load of the whole app, so the cases are the mechanisms, not the matrix.
 */
import { test, expect } from "@playwright/test";

/** Theme and mode for the background cases: every theme, and one of them in dark. */
const BACKGROUND_CASES = [
  ["github", "light"],
  ["github", "dark"],
  ["modern", "light"],
  ["geek", "light"],
  ["doodle", "light"],
];
const SETTINGS = JSON.stringify({ transparency: 25, mode: "cover", position: "center center" });

const SELECTORS = {
  layer: ".ui-shell > [data-wallpaper-layer]",
  // What the sidebar lays over the image is drawn by the page's surface, up to their common edge.
  sidebar: ".pk-app-shell-surface::before",
  bubble: '[data-slot="bubble-content"]',
  banner: '[data-slot="alert-banner"]',
  notice: '[data-slot="alert"]',
  approval: '[data-slot="confirmation"]',
};

/** A small fixture image of strong, light and dark bands, as the PNG data URL the app stores. */
let image = "";
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  image = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 40;
    const g = canvas.getContext("2d");
    ["#1d4ed8", "#f8fafc", "#111827", "#f59e0b"].forEach((colour, i) => {
      g.fillStyle = colour;
      g.fillRect(i * 16, 0, 16, 40);
    });
    return canvas.toDataURL("image/png");
  });
  await page.close();
});

/** Opens the approval conversation, waiting until the bubble, the notices and the card are up. */
async function openChat(page, { theme, mode = "light", wallpaper }) {
  await page.setViewportSize({ width: 1280, height: 800 });
  const params = new URLSearchParams({
    route: "/chat/s-publish",
    theme,
    mode,
    accent: "neutral",
    size: "m",
    latin: "theme",
    cjk: "theme",
    lang: "en",
    notices: "1",
  });
  if (wallpaper) {
    params.set("wallpaper", image);
    params.set("wallpaperSettings", SETTINGS);
  }
  await page.goto(`/app.html?${params}`);
  // The dev server compiles the whole app on the first visit, and may reload it once while it
  // optimizes the app's dependencies; the frame's state is all in its URL, so a reload is harmless.
  await expect(page.locator(SELECTORS.bubble).first()).toBeVisible({ timeout: 45_000 });
  for (const selector of [SELECTORS.banner, SELECTORS.notice, SELECTORS.approval]) {
    await expect(page.locator(selector).first()).toBeVisible();
  }
}

/**
 * Each surface's computed background as 0–255 channels and an alpha, read off a painted pixel (a
 * theme may write its colours in any space), and whether the image layer is drawn.
 */
const fills = (page, selectors = SELECTORS) =>
  page.evaluate((selectors) => {
    const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    const out = {};
    for (const [name, selector] of Object.entries(selectors)) {
      const [box, pseudo] = selector.split("::");
      const el = document.querySelector(box);
      if (name === "layer") out.layer = el !== null;
      else if (el !== null) {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = getComputedStyle(el, pseudo && `::${pseudo}`).backgroundColor;
        canvas.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
        out[name] = { r, g, b, a: a / 255 };
      }
    }
    return out;
  }, selectors);

const translucent = (c) => c.a > 0 && c.a < 1;

test.describe("message fills on a custom background", () => {
  for (const [theme, mode] of BACKGROUND_CASES) {
    test(`let the image through the sidebar, the bubble, the notices and the approval card (${theme}, ${mode})`, async ({
      page,
    }) => {
      await openChat(page, { theme, mode, wallpaper: true });
      const f = await fills(page);
      expect(f.layer).toBe(true);
      for (const name of ["sidebar", "bubble", "banner", "notice", "approval"]) {
        expect.soft(translucent(f[name]), `${name} ${JSON.stringify(f[name])}`).toBe(true);
      }
    });
  }

  test("keep the bubble opaque without a background, a gray for the theme's accent (Primer)", async ({
    page,
  }) => {
    await openChat(page, { theme: "github", wallpaper: false });
    const { bubble, layer } = await fills(page);
    expect(layer).toBe(false);
    expect(bubble.a).toBe(1);
    const spread = Math.max(bubble.r, bubble.g, bubble.b) - Math.min(bubble.r, bubble.g, bubble.b);
    expect(spread, JSON.stringify(bubble)).toBeLessThanOrEqual(3);
  });

  test("turn solid again when the system asks for reduced transparency (Primer)", async ({
    page,
  }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
    });
    await openChat(page, { theme: "github", wallpaper: true });
    const reduced = await page.evaluate(
      () => matchMedia("(prefers-reduced-transparency: reduce)").matches,
    );
    test.skip(!reduced, "this Chromium does not emulate prefers-reduced-transparency");
    const f = await fills(page);
    expect(f.layer).toBe(true);
    for (const name of ["sidebar", "bubble", "banner", "notice"]) {
      expect(f[name].a, `${name} ${JSON.stringify(f[name])}`).toBe(1);
    }
  });

  test("float a toast on its own opaque surface, outside the shell (Frost)", async ({ page }) => {
    await openChat(page, { theme: "modern", wallpaper: true });
    await page.locator('[data-session-id="s-publish"]').click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy ID" }).click();
    const toast = page.locator('[data-slot="toast"]').last();
    await expect(toast).toBeVisible();
    expect(await toast.evaluate((el) => el.closest(".ui-shell") !== null)).toBe(false);
    const { fill } = await fills(page, { fill: '[data-slot="toast"]' });
    expect(fill.a).toBe(1);
  });
});
