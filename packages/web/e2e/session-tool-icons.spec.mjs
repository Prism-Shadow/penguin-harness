/**
 * One thing has one icon, as a browser draws it (test/one-icon.test.ts holds the source to it):
 *
 * - a dock tool wears one drawing in the launcher's menu, in the "+" menu, on its tab and on its
 *   row in the sidebar, and the docked App Center's tab wears the App Center's;
 * - the launcher's labels start on one line, its last command's too;
 */
import { expect, test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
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
