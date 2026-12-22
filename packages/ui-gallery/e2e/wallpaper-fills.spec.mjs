/**
 * Fills on a custom background, measured where only a browser can: the computed colours of the
 * framed app (`app.html`), with the background seeded the way a user's browser holds it (the
 * frame's `wallpaper` params write the two storage keys) and the initial-password banner raised
 * (`notices=1`). The approval conversation then holds a user bubble, a tool call waiting on
 * approval in its card, and the banner across the content pane.
 *
 * - Given a background, in each theme, the image is drawn under the shell, and the sidebar, the
 *   user bubble, the banner, the approval card and the composer let it through: translucent, never
 *   clear and never an opaque plate over it.
 * - Given no background, the bubble is opaque, a gray for the theme's own accent.
 * - Given a background and reduced transparency, the sidebar, the bubble and the banner are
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
  sidebar: '[data-slot="sidebar-inner"]',
  bubble: '[data-slot="bubble-content"]',
  banner: '[data-slot="alert-banner"]',
  approval: '[data-slot="confirmation"]',
  composer: '[data-slot="composer"]',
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

/** A computed colour, `rgb()`/`rgba()` or `color(srgb …)`, as 0–255 channels and an alpha. */
function rgba(css) {
  const legacy = /^rgba?\(([^)]+)\)$/.exec(css);
  if (legacy) {
    const [r, g, b, a = 1] = legacy[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r, g, b, a };
  }
  const srgb = /^color\(srgb ([^)]+)\)$/.exec(css);
  if (srgb) {
    const [channels, alpha] = srgb[1].split("/");
    const [r, g, b] = channels
      .trim()
      .split(/\s+/)
      .map((c) => Number(c) * 255);
    return { r, g, b, a: alpha === undefined ? 1 : Number(alpha) };
  }
  // Another space (Primer's tone tints are oklch): only the alpha is read from these.
  const other = /^[a-z-]+\(([^)]+)\)$/.exec(css);
  if (other) {
    const alpha = other[1].split("/")[1];
    return { r: NaN, g: NaN, b: NaN, a: alpha === undefined ? 1 : Number(alpha) };
  }
  throw new Error(`unreadable colour: ${css}`);
}

/** Opens the approval conversation, waiting until the bubble, the banner and the card are up. */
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
  for (const selector of [SELECTORS.banner, SELECTORS.approval]) {
    await expect(page.locator(selector).first()).toBeVisible();
  }
}

/** Each surface's computed background, and whether the image layer is drawn. */
async function fills(page) {
  const found = await page.evaluate((selectors) => {
    const out = {};
    for (const [name, selector] of Object.entries(selectors)) {
      const el = document.querySelector(selector);
      out[name] = el === null ? null : getComputedStyle(el).backgroundColor;
    }
    return out;
  }, SELECTORS);
  const colours = Object.fromEntries(
    Object.entries(found)
      .filter(([name, css]) => name !== "layer" && css !== null)
      .map(([name, css]) => [name, rgba(css)]),
  );
  return { layer: found.layer !== null, ...colours };
}

const translucent = (c) => c.a > 0 && c.a < 1;

test.describe("message fills on a custom background", () => {
  for (const [theme, mode] of BACKGROUND_CASES) {
    test(`let the image through the sidebar, the bubble, the banner and the approval card (${theme}, ${mode})`, async ({
      page,
    }) => {
      await openChat(page, { theme, mode, wallpaper: true });
      const f = await fills(page);
      expect(f.layer).toBe(true);
      for (const name of ["sidebar", "bubble", "banner", "approval", "composer"]) {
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
    for (const name of ["sidebar", "bubble", "banner"]) {
      expect(f[name].a, `${name} ${JSON.stringify(f[name])}`).toBe(1);
    }
  });

  test("float a toast on its own opaque surface, outside the shell (Frost)", async ({ page }) => {
    await openChat(page, { theme: "modern", wallpaper: true });
    await page.locator('[data-session-id="s-publish"]').click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy session ID" }).click();
    const toast = page.locator('[data-slot="toast"]').last();
    await expect(toast).toBeVisible();
    const found = await toast.evaluate((el) => ({
      inShell: el.closest(".ui-shell") !== null,
      fill: getComputedStyle(el).backgroundColor,
    }));
    expect(found.inShell).toBe(false);
    expect(rgba(found.fill).a).toBe(1);
  });
});
