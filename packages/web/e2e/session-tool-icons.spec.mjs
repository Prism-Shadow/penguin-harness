/**
 * One thing has one icon, as a browser draws it (test/one-icon.test.ts holds the source to it):
 *
 * - a dock tool wears one drawing in the launcher's menu, in the "+" menu, on its tab and on its
 *   row in the sidebar, and the docked App Center's tab wears the App Center's;
 * - the launcher's labels start on one line, its last command's too;
 * - a plugin's icon in Settings covers the plate the other rows' line icons stand on, whatever
 *   size the theme gives the plate;
 * - what a suggested schedule's row says is readable on it (4.5:1), at rest and hovered, no word
 *   leaves its row, its time stays on one line on a phone, in Chinese and in English, and its
 *   drawing is there in the first frame that shows the row.
 */
import { expect, test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin, userFor } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { withSandboxBackend } from "./sandbox-backend.mjs";
import { shortcutsButton } from "./shortcuts.mjs";

const catalogKinds = ["terminal", "builtin-browser"];
const kinds = ["workspace", ...catalogKinds, "agents", "trace", "memory"];
/** A row's or a tab's drawing: one file at every size, so the same address. */
const drawing = (root) => root.locator(".pk-app-icon > img").first().getAttribute("src");
// An app's own picture, on its card and on its row in the sidebar.
const mark = (root, kind) =>
  root.locator(
    ["data-app", "data-app-row"]
      .map((name) => "[" + name + '="system_agent/session-tools-' + kind + '"] img')
      .join(", "),
  );
const picture = (root, kind) => mark(root, kind).first().getAttribute("src");

for (const [name, width, themeId, themeMode] of [
  ["desktop", 1280, "modern", "dark"],
  ["phone", 375, "doodle", "light"],
]) {
  test.describe(name, () => {
    test.use({ viewport: { width, height: 800 }, hasTouch: name === "phone" });

    test("a dock tool wears one drawing in the menus, on its tab and in the sidebar", async ({
      page,
    }) => {
      await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
      await setAccountPrefs(page.request, { lang: "en", themeId, themeMode });
      const { projects } = await (await page.request.get("/api/projects")).json();
      const project = "/api/projects/" + projects[0].projectId;
      const model = {
        provider: "custom",
        modelId: "claude-4-8",
        baseUrl: process.env.MOCK_URL,
        apiKey: "sk-test",
        contextWindow: 1000000,
      };
      await expect(
        await page.request.put(project + "/models", {
          data: { defaultModel: model, models: [model] },
        }),
      ).toBeOK();
      await page.goto("/apps");
      const catalog = page.locator('[data-workspace-page="catalog"]:visible');
      const marks = new Map();
      const shortcutsByKind = new Map();
      for (const kind of catalogKinds) {
        await expect(mark(catalog, kind)).toBeVisible();
        marks.set(kind, await picture(catalog, kind));
      }
      const filesTile = catalog.locator('li[data-app="system_agent/session-tools-workspace"]');
      await expect(filesTile).toHaveCount(0);
      const ids = [];
      const drawer = page.getByRole("banner").getByRole("button", { name: /^Chats/ });
      for (let i = 0; i < 2; i++) {
        const created = await page.request.post(project + "/agents/default_agent/sessions", {
          data: {},
        });
        await expect(created).toBeOK();
        ids.push((await created.json()).session.sessionId);
      }
      for (const id of ids) {
        // Use the workspace row for an in-app navigation so the first running tool stays mounted.
        if (id === ids[0]) await page.goto("/chat/" + id);
        else {
          if (name === "phone") await drawer.click();
          await page
            .locator('[data-session-id="' + id + '"]:visible')
            .first()
            .click();
        }
        const shortcuts = await shortcutsButton(page);
        await shortcuts.click();
        for (const kind of kinds) {
          const entry = page.getByTestId("dock-launcher-open-" + kind);
          const glyph = await drawing(entry);
          if (shortcutsByKind.has(kind)) expect(glyph).toBe(shortcutsByKind.get(kind));
          else shortcutsByKind.set(kind, glyph);
        }
        expect(new Set(shortcutsByKind.values()).size).toBe(kinds.length);
        const starts = await page.getByTestId("dock-launcher-fan").evaluate((menu) =>
          [...menu.querySelectorAll("[role=menuitem]")].map((row) => {
            const words = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
            const label = document.createRange();
            label.selectNode(words.nextNode());
            return Math.round(label.getBoundingClientRect().x);
          }),
        );
        expect.soft(new Set(starts).size, starts.join(" ")).toBe(1);
        if (id === ids[0]) {
          const appCenter = page.getByTestId("dock-launcher-open-app-center");
          const catalogIcon = await drawing(appCenter);
          await appCenter.click();
          for (const kind of catalogKinds) {
            await expect(mark(catalog, kind)).toBeVisible();
            expect(await picture(catalog, kind)).toBe(marks.get(kind));
          }
          await expect(filesTile).toHaveCount(0);
          const closeCatalog = page.locator(
            '[data-slot="dock-tab-close"][aria-label="Close panel: App Center"]',
          );
          const catalogTab = page.getByTestId("dock-tab").filter({ hasText: "App Center" });
          expect(await drawing(catalogTab)).toBe(catalogIcon);
          const dock = page.getByTestId("dock").filter({ has: closeCatalog });
          await dock.getByTestId("dock-add").click();
          for (const kind of kinds) {
            const entry = page.getByTestId("dock-add-" + kind);
            await expect(entry).toBeVisible();
            expect(await drawing(entry)).toBe(shortcutsByKind.get(kind));
          }
          await page.keyboard.press("Escape");
          await closeCatalog.click();
          // The dock without a tab stays open on its start page, and the ball tucked away.
          await page.locator('[data-testid^="dock-toggle-"][aria-pressed="true"]').click();
          await (await shortcutsButton(page)).click();
        }
        const terminal = page.getByTestId("dock-launcher-open-terminal");
        if (name === "phone") await terminal.tap();
        else await terminal.click();
        const tab = page.locator(
          '[data-testid="dock-tab"][data-tab-id^=":app:session-tool/terminal"]:visible',
        );
        await expect(tab).toBeVisible();
        expect(await drawing(tab)).toBe(shortcutsByKind.get("terminal"));
      }
      if (name === "phone") await drawer.click();
      const running = page.getByRole("navigation", { name: "Apps", exact: true });
      await expect(mark(running, "terminal")).toHaveCount(0);
      await page.getByRole("link", { name: /^App Center(?: ·|$)/ }).click();
      await catalog
        .locator('li[data-app="system_agent/session-tools-terminal"] > button')
        .first()
        .click();
      await expect(
        page.getByRole("searchbox", { name: "Search Sessions with open terminals" }),
      ).toBeVisible();
      if (name === "phone") await drawer.click();
      await expect(mark(running, "terminal")).toBeVisible();
      expect(await picture(running, "terminal")).toBe(shortcutsByKind.get("terminal"));
    });
  });
}

const THEMES = ["modern", "github", "geek", "doodle"];

test("a plugin's icon covers its row's plate in Settings, in every theme", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await withSandboxBackend(page);
  for (const themeId of THEMES) {
    await setAccountPrefs(page.request, { lang: "en", themeId, themeMode: "light" });
    await page.goto("/settings/access");
    // Left open, it is open again.
    const advanced = page.getByRole("button", { name: /^Advanced/ });
    if ((await advanced.getAttribute("aria-expanded")) !== "true") await advanced.click();
    const plate = page
      .locator(".pk-item-media-variant-icon")
      .filter({ has: page.locator(".pk-app-icon") })
      .first();
    await expect(plate).toBeVisible();
    const box = await plate.boundingBox();
    const icon = await plate.locator(".pk-app-icon").boundingBox();
    for (const side of ["x", "y", "width", "height"])
      expect.soft(Math.abs(icon[side] - box[side]), `${themeId} ${side}`).toBeLessThan(0.5);
  }
});

/** The contrast of an element's ink on its row's fill, read from the row's own pixels. */
async function inkOnRow(row, text) {
  const png = (await row.screenshot({ animations: "disabled" })).toString("base64");
  return text.evaluate(async (element, data) => {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    canvas.width = image.width;
    canvas.height = image.height;
    context.drawImage(image, 0, 0);
    // The middle of the lower edge: under the text, beside the icon. (A screenshot with animations
    // off is of the finished hover.)
    const at = [Math.round(image.width / 2), Math.round(image.height * 0.96)];
    const fill = context.getImageData(...at, 1, 1).data;
    context.fillStyle = getComputedStyle(element).color;
    context.fillRect(...at, 1, 1);
    const ink = context.getImageData(...at, 1, 1).data;
    const light = ([r, g, b]) => {
      const [x, y, z] = [r, g, b].map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    const [a, b] = [light(ink), light(fill)].sort((p, q) => q - p);
    return (a + 0.05) / (b + 0.05);
  }, png);
}

/**
 * The suggested schedules' rows; each says its name, its time and what it does. They stand where no
 * task is, so these cases have a person of their own.
 */
const rows = (page) =>
  page.locator('button[data-slot="item"]').filter({ has: page.locator(".pk-app-icon > img") });

test("a suggested schedule's text is readable on its row, hovered too, in every theme", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await provisionAndLogin(page.request, userFor("suggesttext"), "password123");
  for (const themeId of THEMES)
    for (const themeMode of ["light", "dark"]) {
      await setAccountPrefs(page.request, { lang: "en", themeId, themeMode });
      await page.goto("/agents/default_agent?tab=schedules");
      const row = rows(page).first();
      const text = row.locator('[data-slot="item-description"]');
      await expect(text).toBeVisible();
      for (const state of ["at rest", "hovered"]) {
        if (state === "hovered") await row.hover();
        else await page.mouse.move(0, 0);
        const contrast = await inkOnRow(row, text);
        expect.soft(contrast, `${themeId} ${themeMode} ${state}`).toBeGreaterThanOrEqual(4.5);
      }
    }
});

for (const lang of ["zh", "en"])
  test(`the suggested schedules hold together on a phone and beside the sidebar, ${lang}`, async ({
    page,
  }) => {
    await provisionAndLogin(page.request, userFor(`suggestrows${lang}`), "password123");
    await setAccountPrefs(page.request, { lang, themeId: "modern", themeMode: "light" });
    for (const width of [390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/agents/default_agent?tab=schedules");
      await expect(rows(page)).toHaveCount(4);
      const seen = await rows(page).evaluateAll((all) =>
        all.map((row) => {
          const box = row.getBoundingClientRect();
          const time = document.createRange();
          const says = row.querySelector('[data-slot="item-description"]').firstChild;
          time.setStart(says, 0);
          time.setEnd(says, says.data.indexOf(" · "));
          const lines = new Set([...time.getClientRects()].map((rect) => Math.round(rect.y))).size;
          const words = document.createRange();
          words.selectNodeContents(row);
          const over =
            Math.max(...[...words.getClientRects()].map((rect) => rect.right)) - box.right;
          return { lines, over };
        }),
      );
      expect
        .soft(
          seen.map((row) => row.lines),
          `${width}`,
        )
        .toEqual([1, 1, 1, 1]);
      expect.soft(Math.max(...seen.map((row) => row.over)), `${width}`).toBeLessThan(0);
    }
  });

test("the suggested schedules are painted with their drawings in the first frame", async ({
  page,
}) => {
  await provisionAndLogin(page.request, userFor("suggestframe"), "password123");
  // A drawing that is a file of its own would come long after the words.
  await page.route(/\.svg/, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue().catch(() => {});
  });
  await page.addInitScript(() => {
    const look = () => {
      const icons = [...document.querySelectorAll('button[data-slot="item"] .pk-app-icon > img')];
      if (icons.length === 0) return requestAnimationFrame(look);
      window.__first = icons.map((icon) => icon.complete && icon.naturalWidth > 0);
    };
    requestAnimationFrame(look);
  });
  await page.goto("/agents/default_agent?tab=schedules");
  await expect.poll(() => page.evaluate(() => window.__first)).toEqual([true, true, true, true]);
});
