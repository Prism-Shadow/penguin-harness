/**
 * Settings → Appearance: how much of the desktop shows through the sidebar.
 *
 * - Given a window without the macOS material, or one over the user's own picture, there is no such
 *   row; the picture's own slider has another name.
 * - Given the slider held, the sidebar follows it and nothing is set; given Esc, it goes back.
 * - Given it is let go, the value is this device's: in its storage, not in the account, and on the
 *   page before the app itself starts after a reload.
 * - Given the light mode, the clear end takes nearly the whole tint away.
 * - Given a theme whose own tint is nearly opaque, the slider starts at it, and a value kept from
 *   the opaque side is the default; given a theme with its own sidebar colour, the default is in the
 *   middle and the start is opaque. Given a switch between them, the kept value stays.
 * - Given Undo, the default's place on the slider or "Restore the default look", the sidebar is the theme's
 *   own again.
 * - Given another window of the app, on any page, its sidebar follows.
 * - Given a value set elsewhere, it holds: neither a value the slider still waits to set nor the
 *   sidebar's text, on its way to the value before, brings that one back.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { standInBridge } from "./window-bridge.mjs";

const BASE = process.env.BASE_URL;
const ROW = "[data-settings-anchor=sidebar-transparency]";
/** "Restore the default look" (lib/shortcuts/registry.ts). */
const RESTORE = process.platform === "darwin" ? "Meta+Alt+Shift+Digit0" : "Alt+Shift+Digit0";

async function open(
  page,
  { material = true, picture = "none", themeId = "modern", themeMode = "dark", own = null } = {},
) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, {
    lang: "en",
    initialPasswordBannerDismissed: true,
    themeId,
    themeMode,
    accent: "neutral",
    ownThemes: own && [own],
    ownTheme: own && own.id,
    background: { transparency: 80, mode: "cover", position: "center center", picture },
  });
  if (material) await page.addInitScript(standInBridge);
  await page.goto(`${BASE}/settings/appearance`);
  await expect(page.locator("[data-slot=appearance-preview]")).toBeVisible({ timeout: 60_000 });
  // What loads after it moves the rows.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

// The other specs use the same account.
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  await setAccountPrefs(page.request, { ownThemes: null, ownTheme: null });
});

const MOSS = {
  id: "moss0001",
  name: "Moss",
  base: "modern",
  light: { accent: "#1f7a4d", sidebar: "#cfe0d2" },
  dark: {},
};

/** How strongly the tint covers what is behind the window, 0 to 1. */
const tint = (page) =>
  page.evaluate(() => {
    const color = getComputedStyle(document.querySelector(".ui-shell")).backgroundColor;
    return Number(color.match(/\/ ([\d.]+)\)/)?.[1] ?? 1);
  });
const kept = (page) => page.evaluate(() => localStorage.getItem("penguin.sidebarClarity"));

/** Takes the knob and holds it at a share of the track. */
async function hold(page, share) {
  const row = page.locator(ROW);
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const [knob, track] = [
    await row.locator("[data-slot=slider-thumb]").boundingBox(),
    await row.locator("[data-slot=slider]").boundingBox(),
  ];
  const y = knob.y + knob.height / 2;
  await page.mouse.move(knob.x + knob.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * share, y, { steps: 6 });
}

test("the sidebar follows the held slider, and only letting go sets it", async ({ page }) => {
  await open(page);
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  const rest = await tint(page);
  expect(rest).toBeCloseTo(0.94, 2);

  await hold(page, 1);
  await expect(knob).toHaveAttribute("aria-valuetext", "100%");
  expect(await tint(page)).toBeLessThan(rest * 0.5);
  expect(await kept(page)).toBeNull();
  await page.keyboard.press("Escape");
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  expect(await tint(page)).toBeCloseTo(rest, 2);
  await page.mouse.up();
  expect(await kept(page)).toBeNull();
  await expect(page).toHaveURL(/settings\/appearance/);

  await hold(page, 1);
  await page.mouse.up();
  await expect(knob).toHaveAttribute("aria-valuetext", "100%");
  await expect.poll(() => kept(page)).toBe("100");
  const { prefs } = await (await page.request.get(`${BASE}/api/me/prefs`)).json();
  expect(JSON.stringify(prefs)).not.toMatch(/clarity/i);

  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  expect(await tint(page)).toBeCloseTo(rest, 2);
  expect(await kept(page)).toBeNull();
});

test("in light the clear end takes nearly the whole tint away", async ({ page }) => {
  await open(page, { themeMode: "light" });
  expect(await tint(page)).toBeCloseTo(0.94, 2);
  await hold(page, 1);
  await expect.poll(() => tint(page)).toBeLessThan(0.07);
  await page.keyboard.press("Escape");
  await expect.poll(() => tint(page)).toBeCloseTo(0.94, 2);
  await page.mouse.up();
});

test("what is set is there before the app starts", async ({ page }) => {
  await open(page);
  await hold(page, 0.99);
  await page.mouse.up();
  await expect.poll(async () => Number(await kept(page))).toBeGreaterThan(95);
  const set = String(Number(await kept(page)) / 50 - 1);
  // The app's own code never arrives.
  await page.route(/\/assets\/.*\.js/, (route) => route.abort());
  await page.reload({ waitUntil: "commit" });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.style.getPropertyValue("--sidebar-clarity")),
    )
    .toBe(set);
});

test("a dragged knob finds the default again", async ({ page }) => {
  await open(page);
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  await hold(page, 0.9);
  await page.mouse.up();
  await expect(knob).not.toHaveAttribute("aria-valuetext", "Default");
  await hold(page, 0);
  await page.mouse.up();
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  await expect.poll(() => kept(page)).toBeNull();
  await knob.press("ArrowRight");
  await expect(knob).toHaveAttribute("aria-valuetext", "2%");
});

test("a value kept from the opaque side shows as the default, a clear one keeps its look", async ({
  page,
}) => {
  await open(page);
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  const rest = await tint(page);
  for (const [stored, said] of [
    ["0", "Default"],
    ["30", "Default"],
    ["75", "50%"],
  ]) {
    await page.evaluate((v) => localStorage.setItem("penguin.sidebarClarity", v), stored);
    await page.reload();
    await expect(knob).toHaveAttribute("aria-valuetext", said);
    if (stored === "75") expect(await tint(page)).toBeCloseTo(rest * 0.7, 2);
    else expect(await tint(page), stored).toBeGreaterThanOrEqual(rest);
    expect(await kept(page)).toBe(stored);
  }
});

test("a theme with its own sidebar colour has both sides", async ({ page }) => {
  await open(page, { themeMode: "light", own: MOSS });
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  await expect(knob).toHaveValue("50");
  await expect.poll(() => tint(page)).toBeCloseTo(0.45, 2);
  await knob.press("ArrowRight");
  await expect(knob).toHaveAttribute("aria-valuetext", "51%");
  await hold(page, 0.9);
  await page.mouse.up();
  await expect(knob).not.toHaveAttribute("aria-valuetext", "51%");
  await hold(page, 0.51);
  await page.mouse.up();
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  await hold(page, 0);
  await page.mouse.up();
  await expect(knob).toHaveAttribute("aria-valuetext", "Opaque");
  await expect.poll(() => kept(page)).toBe("0");
  expect(await tint(page)).toBe(1);
});

test("another theme reads the same value its own way and rewrites nothing", async ({ page }) => {
  await open(page, { themeMode: "light", own: MOSS });
  const knob = page.getByRole("slider", { name: "Sidebar transparency" });
  const themes = page.getByRole("radiogroup", { name: "Theme", exact: true });
  // A press while a theme still fades in reaches nothing, neither the next tile nor the slider.
  const faded = () =>
    expect
      .poll(() => page.evaluate(() => document.documentElement.matches(":active-view-transition")))
      .toBe(false);
  const wear = async (name) => {
    await expect(async () => {
      const tile = themes.getByRole("radio", { name: new RegExp(`^${name}`) });
      await tile.click({ force: true });
      await expect(tile).toBeChecked({ timeout: 1000 });
    }).toPass();
    await faded();
  };
  await knob.press("Home");
  await expect.poll(() => kept(page)).toBe("0");

  await wear("Frost");
  await expect(knob).toHaveAttribute("aria-valuetext", "Default");
  await expect(knob).toHaveValue("0");
  expect(await kept(page)).toBe("0");
  await wear("Moss");
  await expect(knob).toHaveAttribute("aria-valuetext", "Opaque");
  await expect.poll(() => tint(page)).toBe(1);

  await hold(page, 0.8);
  await page.mouse.up();
  await expect.poll(async () => Number(await kept(page))).toBeGreaterThan(70);
  const set = Number(await kept(page));
  await expect(knob).toHaveValue(String(set));
  await wear("Frost");
  await expect(knob).toHaveValue(String((set - 50) * 2));
  expect(await kept(page)).toBe(String(set));
});

test("another window follows, and restoring the default look puts both back", async ({ page }) => {
  await open(page);
  const rest = await tint(page);
  const other = await page.context().newPage();
  await other.addInitScript(standInBridge);
  await other.goto(`${BASE}/settings/general`);
  await expect(other.locator("html")).toHaveAttribute("data-vibrancy", "");
  await page.bringToFront();
  await hold(page, 1);
  await page.mouse.up();
  await expect.poll(() => tint(other)).toBeLessThan(rest * 0.5);
  await other.goto(`${BASE}/settings/appearance`);
  const there = other.getByRole("slider", { name: "Sidebar transparency" });
  await expect(there).toHaveAttribute("aria-valuetext", "100%");

  await page.bringToFront();
  await page.keyboard.press(RESTORE);
  await expect.poll(() => tint(page)).toBeCloseTo(rest, 2);
  expect(await kept(page)).toBeNull();
  await expect(there).toHaveAttribute("aria-valuetext", "Default");
  await expect.poll(() => tint(other)).toBeCloseTo(rest, 2);
});

test("the quiet text follows the clear end once the value is set", async ({ page }) => {
  await open(page);
  const quiet = () =>
    page
      .locator('[data-slot="sidebar"]')
      .first()
      .evaluate((el) => {
        const probe = el.appendChild(document.createElement("i"));
        probe.style.color = "var(--muted-foreground)";
        const { color } = getComputedStyle(probe);
        probe.remove();
        return Number(color.match(/srgb ([\d.]+)/)?.[1]);
      });
  const rest = await quiet();
  await page.getByRole("slider", { name: "Sidebar transparency" }).press("End");
  await expect.poll(() => quiet()).toBeGreaterThan(rest + 0.04);
  // It came in parts, and none of them is left with a value of its own.
  await expect(page.locator("[data-ink-part]")).toHaveCount(0);
  // A shell and a sidebar drawn anew have it as well.
  await expect(page.locator("style[data-sidebar-clarity]")).toHaveCount(1);
  const [clear, ink] = [await tint(page), await quiet()];
  await page.evaluate(() => {
    document.querySelector(".pk-app-shell").style.removeProperty("--sidebar-held");
    document.querySelector('[data-slot="sidebar"]').style.removeProperty("--sidebar-clarity");
  });
  expect([await tint(page), await quiet()]).toEqual([clear, ink]);
  await page.getByRole("slider", { name: "Sidebar transparency" }).press("Home");
  await expect.poll(() => quiet()).toBeCloseTo(rest, 3);
});

test("the quiet texts in view take their colour in the same frame", async ({ page }) => {
  await open(page);
  await page.getByRole("slider", { name: "Sidebar transparency" }).focus();
  const looks = page.evaluate(
    () =>
      new Promise((resolve) => {
        const bar = document.querySelector('[data-slot="sidebar"]');
        const colour = (el) => getComputedStyle(el).color;
        const probe = bar.appendChild(document.createElement("i"));
        probe.style.color = "var(--muted-foreground)";
        const quiet = colour(probe);
        probe.remove();
        const texts = [...bar.querySelectorAll("*")].filter((el) => {
          const { top, width } = el.getBoundingClientRect();
          return colour(el) === quiet && width > 0 && top < innerHeight;
        });
        const seen = new Set();
        const until = performance.now() + 900;
        const look = () => {
          seen.add(texts.map(colour).join());
          if (performance.now() < until) requestAnimationFrame(look);
          else resolve({ texts: texts.length, looks: seen.size });
        };
        look();
      }),
  );
  await page.keyboard.press("End");
  const { texts, looks: count } = await looks;
  expect(texts).toBeGreaterThan(1);
  // Before and after.
  expect(count).toBe(2);
});

for (const [from, set] of [
  ["Restore the default look", (page) => page.keyboard.press(RESTORE)],
  [
    "another window",
    (page) =>
      page.evaluate(() => {
        localStorage.removeItem("penguin.sidebarClarity");
        dispatchEvent(new StorageEvent("storage", { key: "penguin.sidebarClarity" }));
      }),
  ],
]) {
  test(`${from} drops what the slider still waits to set`, async ({ page }) => {
    await open(page);
    const rest = await tint(page);
    const knob = page.getByRole("slider", { name: "Sidebar transparency" });
    await knob.press("End");
    await set(page);
    expect(await kept(page)).toBeNull();
    // Longer than the slider waits.
    await page.waitForTimeout(400);
    expect(await kept(page)).toBeNull();
    await expect(knob).toHaveAttribute("aria-valuetext", "Default");
    expect(await tint(page)).toBeCloseTo(rest, 2);
  });
}

test("a value set while the text takes its colour keeps the sidebar", async ({ page }) => {
  await open(page);
  await page.getByRole("slider", { name: "Sidebar transparency" }).focus();
  const seen = page.evaluate(
    () =>
      new Promise((resolve) => {
        const shell = document.querySelector(".ui-shell");
        const begun = new MutationObserver(() => {
          begun.disconnect();
          localStorage.setItem("penguin.sidebarClarity", "0");
          dispatchEvent(new StorageEvent("storage", { key: "penguin.sidebarClarity" }));
          const tints = new Set();
          const until = performance.now() + 700;
          const look = () => {
            tints.add(getComputedStyle(shell).backgroundColor);
            if (performance.now() < until) requestAnimationFrame(look);
            else resolve([...tints]);
          };
          look();
        });
        begun.observe(shell, {
          attributes: true,
          attributeFilter: ["data-ink-part"],
          subtree: true,
        });
      }),
  );
  await page.keyboard.press("End");
  expect(await seen).toHaveLength(1);
  expect(await tint(page)).toBe(1);
  await expect(page.locator("[data-ink-part]")).toHaveCount(0);
});

for (const [name, setup] of [
  ["a browser", { material: false }],
  ["a theme that keeps its sidebar opaque", { themeId: "geek" }],
  ["a window over a picture", { picture: "dunes" }],
]) {
  test(`${name} has no such row`, async ({ page }) => {
    await open(page, setup);
    await expect(page.locator("[data-settings-anchor=accent]")).toBeVisible();
    await expect(page.locator(ROW)).toHaveCount(0);
    if (setup.picture)
      await expect(page.getByRole("slider", { name: "Picture transparency" })).toBeVisible();
  });
}
