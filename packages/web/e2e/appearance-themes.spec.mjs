/**
 * Settings → Appearance: a theme of one's own.
 *
 * - Given a colour is changed, the whole app wears it; leaving asks, and gives it back.
 * - Given a colour is dragged, the preview follows, and the rest of the app once it is let go.
 * - Given the theme is saved, it stands among the pictures and shows, also after a reload.
 * - Given another theme is chosen, nothing of the own one stays on the page.
 * - Given text nobody could read, the app keeps the base's colours and the row offers a way out.
 * - Given a theme's file with more in it than values, only the values are taken and the rest named.
 * - Given each built-in theme as the base, the own one's colours show in light and in dark.
 * - Given such text, Save leads to the way to mend it and saves nothing.
 * - Given Alt+Shift+0 in the editor, the default look is back at once; unsaved work is asked about.
 * - Given a browser with no room left, the theme shows and the next start is not empty.
 * - Given a theme kept with such text, Appearance says which mode shows the base, and mends it.
 * - Given an approval waits, its words, buttons and sign can be read, on an imported pack too.
 * - Given another name in the editor, the theme is renamed; a name in use is refused.
 * - Given an imported pack as the base, the editor starts from the pack's own colours.
 * - Given Alt+Shift+0, the default look is back and the own theme is still there.
 */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const DEFAULT_LOOK = `${process.platform === "darwin" ? "Meta+" : ""}Alt+Shift+Digit0`;
const { strFromU8, strToU8, unzipSync, zipSync } = createRequire(
  new URL("../../server/package.json", import.meta.url),
)("fflate");

async function open(page, prefs = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, {
    lang: "en",
    themeId: "modern",
    themeMode: "light",
    accent: "neutral",
    fontLatin: "theme",
    ownThemes: null,
    ownTheme: null,
    ...prefs,
  });
  await page.goto(`${BASE}/settings/appearance`);
  await expect(themes(page)).toBeVisible({ timeout: 60_000 });
}
// The other specs use the same account.
test.afterEach(async ({ page }) => {
  await page.goto("about:blank");
  await setAccountPrefs(page.request, {
    themeId: "modern",
    textSize: "m",
    ownThemes: null,
    ownTheme: null,
  });
});
const themes = (page) => page.getByRole("radiogroup", { name: "Theme", exact: true });
const value = (page, name) =>
  page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
/** The tile after the last theme, and one of the two ways it offers. */
async function fromTile(page, way) {
  await page.getByRole("button", { name: "Make or import", exact: true }).click();
  await page.getByRole("menuitem", { name: way }).click();
}
const customize = (page) => fromTile(page, "Customize this theme");
/** Opens the worn theme's page. The page before it stays until then, with an Adjust and modes of its own. */
async function edit(page) {
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
}
async function color(page, name, hex) {
  await page.getByRole("button", { name: new RegExp(`^#[0-9a-f]{6}, ${name}$`) }).click();
  const box = page.getByRole("dialog").getByRole("textbox");
  await box.fill(hex);
  await box.press("Enter");
  await page.keyboard.press("Escape");
}
const MOSS = {
  id: "moss0001",
  name: "Moss",
  base: "modern",
  light: { accent: "#1f7a4d", sidebar: "#cfe0d2" },
  dark: {},
};

test("a colour shows at once, leaving gives it back, saving keeps it", async ({ page }) => {
  await open(page);
  await customize(page);
  await color(page, "Sidebar", "#cfe0d2");
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  await page
    .getByRole("navigation", { name: /breadcrumb/i })
    .getByText("Appearance")
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^Discard/ })
    .click();
  await expect(themes(page)).toBeVisible();
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("");

  await customize(page);
  await color(page, "Accent", "#1f7a4d");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const naming = page.getByRole("dialog", { name: "Name your theme" });
  await naming.getByRole("button", { name: "Save" }).click();
  await expect(naming.getByRole("alert")).toBeVisible();
  await naming.getByRole("textbox").fill("Moss");
  await naming.getByRole("textbox").press("Enter");
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.waitForTimeout(1_000);
  await page.reload();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked({ timeout: 60_000 });
  expect(await value(page, "--ui-accent")).toBe("#1f7a4d");

  await themes(page).getByRole("radio", { name: "Console" }).click({ force: true });
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("geek");
  expect(
    await page.evaluate(() => [...document.documentElement.style].filter((n) => /^--ui-/.test(n))),
  ).toEqual([]);
});

test("a dragged colour shows in the preview, then everywhere", async ({ page }) => {
  await open(page);
  await customize(page);
  await page.getByRole("button", { name: /^#[0-9a-f]{6}, Accent$/ }).click();
  const area = await page.locator("[data-slot=color-picker-area]").boundingBox();
  const preview = () =>
    page
      .locator("[data-slot=appearance-preview] > [inert]")
      .evaluate((el) => el.style.getPropertyValue("--ui-accent"));
  await page.mouse.move(area.x + area.width / 2, area.y + area.height * 0.9);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width - 6, area.y + area.height * 0.7, { steps: 5 });
  await expect.poll(preview).toMatch(/^#/);
  await page.waitForTimeout(400);
  expect(await value(page, "--ui-accent")).toBe("");
  const dragged = await preview();
  await page.mouse.up();
  await expect.poll(() => value(page, "--ui-accent")).toBe(dragged);
});

test("corners held under the pointer show in the preview, then everywhere", async ({ page }) => {
  await open(page);
  await customize(page);
  // By its name: the page before has a slider too.
  const slider = page
    .locator("[data-slot=slider]")
    .filter({ has: page.getByRole("slider", { name: "Corners" }) });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const before = await value(page, "--ui-radius-md");
  const y = box.y + box.height / 2;
  // The preview is out of view by here: the corner in the row is as round as the number says.
  const sample = page.locator("[data-slot=corner-sample]");
  const place = await sample.boundingBox();
  const seen = [];
  await page.mouse.move(box.x + 8, y);
  await page.mouse.down();
  // Slower than a drag's own pace: each step alone is a single change.
  for (const part of [0.2, 0.5, 0.9]) {
    await page.mouse.move(box.x + box.width * part, y);
    await page.waitForTimeout(300);
    expect(await value(page, "--ui-radius-md")).toBe(before);
    seen.push(await sample.evaluate((el) => getComputedStyle(el).borderStartStartRadius));
    await expect(sample.locator("xpath=following-sibling::*[1]")).toHaveText(
      seen.at(-1).replace("px", " px"),
    );
    expect(await sample.boundingBox()).toEqual(place);
    expect(await slider.boundingBox()).toEqual(box);
  }
  expect(new Set(seen).size).toBe(3);
  await page.mouse.up();
  await expect.poll(() => value(page, "--ui-radius-md")).not.toBe(before);
});

test("Esc lets go of held corners with nothing changed", async ({ page }) => {
  await open(page);
  await customize(page);
  const slider = page
    .locator("[data-slot=slider]")
    .filter({ has: page.getByRole("slider", { name: "Corners" }) });
  const preview = page.locator("[data-slot=appearance-preview] > [inert]");
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const before = await preview.getAttribute("style");
  await page.mouse.move(box.x + 8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 4 });
  await expect.poll(() => preview.getAttribute("style")).not.toBe(before);
  await page.keyboard.press("Escape");
  const rests = async () => {
    await expect.poll(() => preview.getAttribute("style")).toBe(before);
    await expect(page.locator("[data-slot=corner-sample] + span")).toHaveText("Theme");
    await expect(page).toHaveURL(/\/appearance\/customize$/);
  };
  await rests();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
  await page.mouse.up();
  await rests();
});

for (const textSize of ["m", "xl"])
  test(`the corners' slider is long enough to aim with in every window at ${textSize}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, { textSize });
    await customize(page);
    const input = page.getByRole("slider", { name: "Corners" });
    const slider = page.locator("[data-slot=slider]").filter({ has: input });
    const short = [];
    for (const changed of [false, true]) {
      if (changed) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await input.press("ArrowRight");
      }
      for (let width = 1440; width >= 390; width -= 14) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
        const long = (await slider.boundingBox()).width;
        if (long < 110) short.push([changed, width, Math.round(long)]);
      }
    }
    expect(short).toEqual([]);
  });

test("with twenty themes one more is refused, and the line goes with the first that is deleted", async ({
  page,
}) => {
  const twenty = Array.from({ length: 20 }, (_, n) => ({
    ...MOSS,
    id: `moss00${String(n).padStart(2, "0")}`,
    name: `Moss ${n}`,
  }));
  await open(page, { ownThemes: twenty, ownTheme: twenty[0].id });
  const chooser = page.waitForEvent("filechooser");
  await fromTile(page, "Import a theme file…");
  await (
    await chooser
  ).setFiles({
    name: "guest.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  const said = page.getByText("You can keep up to 20 themes. Delete one first.");
  await expect(said).toBeVisible();
  await page
    .locator("[data-slot=item]")
    .filter({ hasText: "Moss 0" })
    .getByRole("button", { name: "Delete" })
    .click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("radio", { name: /^Moss 0/ })).toHaveCount(0);
  await expect(said).toHaveCount(0);
});

test("text nobody could read stays in the preview", async ({ page }) => {
  await open(page);
  await customize(page);
  await color(page, "Text", "#e8e8e8");
  await expect(page.getByText("only the preview shows it")).toBeVisible();
  expect(await value(page, "--ui-fg")).toBe("");
  await page.getByRole("button", { name: "Adjust" }).click();
  await expect(page.getByText("only the preview shows it")).toHaveCount(0);
  await expect.poll(() => value(page, "--ui-fg")).not.toBe("");
});

test("a theme is passed on as values, and only values are taken in", async ({ page }) => {
  await open(page, { ownThemes: [MOSS], ownTheme: MOSS.id });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const text = await readFile(await (await download).path(), "utf8");
  const file = JSON.parse(text);
  expect(file).toMatchObject({ kind: "penguin-theme", name: "Moss", light: MOSS.light });

  const chooser = page.waitForEvent("filechooser");
  await fromTile(page, "Import a theme file…");
  await (
    await chooser
  ).setFiles({
    name: "guest.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        ...file,
        name: "Guest",
        css: "body{display:none}",
        light: { accent: "url(http://127.0.0.1/x)", main: "#fdf6e3" },
      }),
    ),
  });
  await expect(
    page.getByText(/Imported “Guest”\. 2 parts were left out: css, light\.accent/),
  ).toBeVisible();
  await expect(themes(page).getByRole("radio", { name: /^Guest/ })).toBeChecked();
  await expect.poll(() => value(page, "--ui-shell-main-bg")).toBe("#fdf6e3");
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeVisible();
});

// Primer writes its colours in another form (oklch) than the others.
for (const [name, base] of [
  ["Frost", "modern"],
  ["Console", "geek"],
  ["Primer", "github"],
  ["Doodle", "doodle"],
]) {
  test(`a theme that starts from ${name} shows in both modes`, async ({ page }) => {
    const own = { ...MOSS, base, dark: { accent: "#7fd6a4" } };
    await open(page, { themeId: base, ownThemes: [own], ownTheme: own.id });
    await expect.poll(() => value(page, "--ui-accent")).toBe("#1f7a4d");
    const dark = page.getByRole("radio", { name: "Dark", exact: true });
    await page.locator("label", { has: dark }).first().click();
    await expect.poll(() => value(page, "--ui-accent")).toBe("#7fd6a4");
  });
}

test("Alt+Shift+0 brings the default look back and deletes nothing", async ({ page }) => {
  await open(page, { ownThemes: [MOSS], ownTheme: MOSS.id });
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  await page.keyboard.press(DEFAULT_LOOK);
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("");
  await expect(themes(page).getByRole("radio", { name: "Frost", exact: true })).toBeChecked();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeVisible();
});

test("text nobody could read is not saved: Save leads to the way to mend it", async ({ page }) => {
  await open(page);
  await customize(page);
  await color(page, "Text", "#f0f0f0");
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Light", exact: true })).toBeChecked();
  const adjust = page.getByRole("button", { name: "Adjust" });
  await expect(adjust).toBeFocused();
  await expect(page.getByText(/Not saved: in light mode, text on .* can't be read/)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await adjust.press("Enter");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Name your theme" })).toBeVisible();
});

test("text unreadable in both modes is mended in one after the other", async ({ page }) => {
  const own = { ...MOSS, light: { text: "#f0f0f0" }, dark: { text: "#333333" } };
  await open(page, { ownThemes: [own], ownTheme: own.id });
  await edit(page);
  const adjust = page.getByRole("button", { name: "Adjust" });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await adjust.press("Enter");
  // The button is gone with what it mended, and the keyboard's place is on the colour beside it.
  await expect(adjust).toHaveCount(0);
  await expect(page.getByRole("button", { name: /, Text$/ })).toBeFocused();
  await save.click();
  await expect(page.getByText(/Not saved: in dark mode, text on .* can't be read/)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Dark", exact: true })).toBeChecked();
  await expect(adjust).toBeFocused();
  await adjust.press("Enter");
  await expect(adjust).toHaveCount(0);
  await save.click();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked();
});

test("text that no colour makes easy to read is adjusted once in each mode", async ({ page }) => {
  // On a middle grey neither black nor white reaches the contrast asked for.
  const grey = { main: "#777777", text: "#8a8a8a" };
  const own = { ...MOSS, light: grey, dark: grey };
  await open(page, { ownThemes: [own], ownTheme: own.id });
  await edit(page);
  // The accent has an Adjust of its own.
  const adjust = page
    .getByRole("alert")
    .filter({ hasText: /^Text on/ })
    .getByRole("button", { name: "Adjust" });
  const faint = page.getByText(/^Text on .* has a contrast of/);
  const mode = (name) => page.getByRole("radio", { name, exact: true });
  for (const name of ["Light", "Dark"]) {
    await mode(name).click();
    await expect(faint).toBeVisible();
    await adjust.click();
    // As good as it gets: it is still said, and there is nothing more to press.
    await expect(faint).toBeVisible();
    await expect(adjust).toHaveCount(0);
  }
  // Each mode remembers its own.
  await mode("Light").click();
  await expect(faint).toBeVisible();
  await expect(adjust).toHaveCount(0);
  await color(page, "Text", "#8a8a8a");
  await expect(adjust).toBeVisible();
  await mode("Dark").click();
  await expect(faint).toBeVisible();
  await expect(adjust).toHaveCount(0);
});

test("the default look called back in the editor: go on editing, or leave", async ({ page }) => {
  const fonts = { latin: { name: "Zapf Dingbats", scale: 100 } };
  await open(page, {
    themeId: "doodle",
    ownThemes: [{ ...MOSS, base: "doodle", fonts }],
    ownTheme: MOSS.id,
  });
  const look = () =>
    page.evaluate(() => {
      const { theme, fontLatin } = document.documentElement.dataset;
      return [theme, fontLatin, document.documentElement.style.getPropertyValue("--ui-accent")];
    });
  const edit = () => page.getByRole("button", { name: "Edit", exact: true }).click();
  await edit();
  await color(page, "Main area", "#fbf6ea");
  await page.keyboard.press(DEFAULT_LOOK);
  const asked = page.getByRole("alertdialog");
  await expect(asked).toBeVisible();
  await expect.poll(look).toEqual(["modern", undefined, ""]);
  await asked.getByRole("button", { name: "Keep editing" }).click();
  await expect.poll(look).toEqual(["doodle", "own", "#1f7a4d"]);
  await expect(page.getByRole("button", { name: "#fbf6ea, Main area" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked();
  await expect.poll(() => value(page, "--ui-shell-main-bg")).toBe("#fbf6ea");

  // Nothing changed this time: nothing asks.
  await edit();
  await expect(page.getByRole("heading", { name: "Custom theme" })).toBeVisible();
  await page.keyboard.press(DEFAULT_LOOK);
  await expect(themes(page).getByRole("radio", { name: "Frost", exact: true })).toBeChecked();
  await expect(asked).toHaveCount(0);
  await expect.poll(look).toEqual(["modern", undefined, ""]);
});

test("a browser with no room left shows the theme and starts again", async ({ page }) => {
  await open(page, { ownThemes: [MOSS] });
  await page.evaluate(() => {
    let size = 1 << 20;
    for (let at = 0; size >= 8; at++) {
      try {
        localStorage.setItem(`fill${at}`, "x".repeat(size));
      } catch {
        size >>= 1;
      }
    }
    // Room for which theme is chosen, not for all it paints.
    localStorage.setItem("fill0", localStorage.getItem("fill0").slice(120));
  });
  await themes(page).getByRole("radio", { name: /^Moss/ }).click();
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
  expect(await page.evaluate(() => localStorage.getItem("penguin.ownThemePaint"))).toBe(null);
  await page.reload();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toBeChecked();
  await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");

  // Nothing more fits: a longer name is refused, and it is said.
  await edit(page);
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("M".repeat(40));
  await page.evaluate(() => {
    for (let at = 0, size = 64; size >= 1; at++) {
      try {
        localStorage.setItem(`more${at}`, "x".repeat(size));
      } catch {
        size >>= 1;
      }
    }
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Not saved: the browser has no storage left.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
});

/** Doodle under another name, as an imported pack; returns how to take it away. */
async function importPack(page) {
  const exported = await page.request.get(`${BASE}/api/themes/doodle/export`);
  const files = unzipSync(new Uint8Array(await exported.body()));
  for (const [name, bytes] of Object.entries(files)) {
    if (name === "pack.json")
      files[name] = strToU8(JSON.stringify({ ...JSON.parse(strFromU8(bytes)), id: "e2e-pack" }));
    if (name.endsWith(".css"))
      files[name] = strToU8(
        strFromU8(bytes)
          .replaceAll('[data-theme="doodle"]', '[data-theme="e2e-pack"]')
          // Two of the ways a pack may write its root.
          .replace(
            /^:root\[data-theme="e2e-pack"\] \{/m,
            ':root[data-theme="e2e-pack"]:not(.dark), :root[data-theme="e2e-pack"].dark {',
          )
          // A dark card that lets its ground through.
          .replace("--ui-surface: #36243f;", "--ui-surface: rgb(255 255 255 / 0.06);"),
      );
  }
  const imported = await page.request.post(`${BASE}/api/themes?replace=1`, {
    headers: { "Content-Type": "application/octet-stream" },
    data: Buffer.from(zipSync(files)),
  });
  expect(imported.status()).toBe(201);
  return async () => {
    await setAccountPrefs(page.request, {
      themeId: "modern",
      textSize: "m",
      ownThemes: null,
      ownTheme: null,
    });
    await page.request.delete(`${BASE}/api/themes/e2e-pack`);
  };
}

test("a theme on an imported pack starts from the pack's own colours", async ({ page }) => {
  await open(page);
  const remove = await importPack(page);
  try {
    await setAccountPrefs(page.request, {
      themeId: "e2e-pack",
      ownThemes: [{ ...MOSS, base: "e2e-pack", dark: { text: "#d8cfe0" } }],
      ownTheme: MOSS.id,
    });
    await page.reload();
    await expect.poll(() => value(page, "--ui-shell-field")).toBe("#cfe0d2");
    await edit(page);
    await expect(page.getByRole("button", { name: "#fffdf8, Main area" })).toBeVisible();
    await expect(page.getByRole("button", { name: "#402e40, Text" })).toBeVisible();
    await page.getByRole("radio", { name: "Dark", exact: true }).click();
    await expect(page.getByRole("button", { name: "#211d29, Main area" })).toBeVisible();
    await expect.poll(() => value(page, "--ui-fg")).toBe("#d8cfe0");
    await expect(page.getByText("only the preview shows it")).toHaveCount(0);
  } finally {
    await remove();
  }
});

/** The contrast each part of the approval card has on what is painted under it. */
const cardContrasts = (page) =>
  page.evaluate(() => {
    const pen = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    const painted = (el, own) => {
      const layers = [];
      for (let at = el; at; at = at.parentElement) layers.unshift(getComputedStyle(at));
      pen.fillStyle = "white";
      pen.fillRect(0, 0, 1, 1);
      for (const { backgroundColor } of layers) {
        pen.fillStyle = backgroundColor;
        pen.fillRect(0, 0, 1, 1);
      }
      if (own) {
        pen.fillStyle = getComputedStyle(el).color;
        pen.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
    };
    const card = document.querySelector('[data-slot="confirmation"][data-requested]');
    const action = (which) =>
      card.querySelector(`[data-slot="confirmation-action"][data-decision="${which}"]`);
    const parts = {
      title: card.querySelector('[data-slot="confirmation-title"] span'),
      command: card.querySelector('[data-slot="confirmation-request"] code'),
      sign: card.querySelector('[data-slot="confirmation-title"] svg'),
      allow: action("allow"),
      deny: action("deny"),
    };
    return Object.fromEntries(
      Object.entries(parts).map(([name, el]) => {
        const [ink, ground] = [painted(el, true), painted(el, false)];
        return [name, Math.max(ink, ground) / Math.min(ink, ground)];
      }),
    );
  });

for (const base of ["modern", "e2e-pack"]) {
  test(`an approval card can be read under a bold theme on ${base}`, async ({ page }) => {
    await open(page);
    const remove = base === "e2e-pack" ? await importPack(page) : null;
    try {
      const { projectId } = (await (await page.request.get(`${BASE}/api/projects`)).json())
        .projects[0];
      const model = { provider: "custom", modelId: "claude-4-8" };
      const kept = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
        data: {
          defaultModel: model,
          models: [
            {
              ...model,
              apiKey: "sk-mock",
              baseUrl: process.env.MOCK_URL,
              contextWindow: 200000,
            },
          ],
        },
      });
      expect(kept.ok(), await kept.text()).toBeTruthy();
      const made = await page.request.post(
        `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
        { data: { ...model, approvalMode: "always-ask" } },
      );
      expect(made.ok(), await made.text()).toBeTruthy();
      const light = { main: "#d08a2e", text: "#1a1206", accent: "#7a4a10" };
      const dark = { main: "#5a3410", text: "#ffe9cf", accent: "#8a5a20" };
      await setAccountPrefs(page.request, {
        themeId: base,
        ownThemes: [{ ...MOSS, base, light, dark }],
        ownTheme: MOSS.id,
      });
      await page.goto(`${BASE}/chat/${(await made.json()).session.sessionId}`);
      const input = page.getByPlaceholder(/Type a message/);
      await input.fill("launcher clearance check");
      await input.press("Enter");
      await expect(page.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
      for (const [mode, { main }] of Object.entries({ light, dark })) {
        await setAccountPrefs(page.request, { themeMode: mode });
        await page.reload();
        await expect(page.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
        await expect.poll(() => value(page, "--ui-shell-main-bg")).toBe(main);
        for (const [part, ratio] of Object.entries(await cardContrasts(page))) {
          expect(ratio, `${mode} ${part}`).toBeGreaterThanOrEqual(3);
        }
      }
    } finally {
      await remove?.();
      await setAccountPrefs(page.request, { themeMode: "light", ownThemes: null, ownTheme: null });
    }
  });
}

test("the open theme's name stands in a field, and changing it renames the theme", async ({
  page,
}) => {
  await open(page, {
    ownThemes: [MOSS, { ...MOSS, id: "fern0001", name: "Fern" }],
    ownTheme: MOSS.id,
  });
  await edit(page);
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(name).toHaveValue("Moss");
  await name.fill("Fern");
  await save.click();
  await expect(page.getByText("You already have a theme with this name.")).toBeVisible();
  await expect(name).toBeFocused();
  await name.fill("Rainforest");
  await save.click();
  await expect(themes(page).getByRole("radio", { name: /^Rainforest/ })).toBeChecked();
  await expect(themes(page).getByRole("radio", { name: /^Moss/ })).toHaveCount(0);
});

test("a theme from a file whose text can't be read says so, and can be mended", async ({
  page,
}) => {
  await open(page, { ownThemes: [{ ...MOSS, dark: { text: "#333333" } }], ownTheme: MOSS.id });
  const said = page.getByText(/In dark mode, text on .* can't be read, so Frost's colors show/);
  await expect(said).toBeVisible();
  await page.getByRole("button", { name: "Adjust" }).click();
  await expect(said).toHaveCount(0);
});
